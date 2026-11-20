import io
import os
import secrets
import traceback
from collections import defaultdict
from datetime import datetime, timedelta

from flask import Flask, flash, redirect, render_template, request, send_file, url_for
from dotenv import load_dotenv

import solvestreak as ss
import history
import auth
import scheduler
import feedback
import usage
import streaks
import achievements

load_dotenv()

# How many AI generations (Practice Paper, Notes, Solutions, Custom Paper,
# Custom Notes -- each counts as 1, regardless of type) one person can use
# per day. Protects the shared Groq/Gemini/OpenRouter daily quota from being
# used up by a single person once real users are on the app. Configurable
# via .env so it can be tuned without a code change as real usage patterns
# become clear.
DAILY_GENERATIONS_PER_USER = int(os.environ.get("DAILY_GENERATIONS_PER_USER", "3"))

# How many real provider calls (not "generations" -- a 9-bucket Custom Paper
# is 9 calls) the WHOLE app can make across every user, per day, before new
# generations pause for everyone until the next day. Deliberately kept below
# Groq's documented ~1,000/day free-tier ceiling (the provider essentially
# all traffic hits first in the normal case) so the app fails gracefully
# with a clear message instead of random users hitting raw provider errors
# once the real ceiling is reached.
DAILY_GLOBAL_CALL_BUDGET = int(os.environ.get("DAILY_GLOBAL_CALL_BUDGET", "750"))


def _log_unexpected_error(stage, exc):
    """
    Writes a timestamped traceback to error.log in the project directory for
    any exception a route didn't specifically anticipate (QuotaExceededError/
    ModelOverloadedError/NetworkError already get their own clear message and
    status code -- this is the catch-all for everything else, e.g. a bug in
    PDF rendering or a provider returning a shape we didn't expect). Without
    this, an unhandled exception here just shows the person a generic
    "something went wrong" with the real cause visible only in whatever
    terminal the server happens to be running in -- easy to miss, and gone
    once that terminal is closed. Never raises itself -- a logging failure
    shouldn't turn into a second error on top of the first.
    """
    try:
        with open("error.log", "a", encoding="utf-8") as f:
            f.write(f"\n--- {datetime.now().isoformat()} [{stage}] ---\n")
            f.write(traceback.format_exc())
    except Exception:
        pass

app = Flask(__name__)
history.init_history_db()
auth.init_db()
feedback.init_feedback_db()
usage.init_usage_db()

# Starts the daily-run schedule immediately at app startup (not just once
# someone opens Settings and re-saves a time). On Windows this is a no-op
# -- schtasks already runs independently of this process -- but once
# deployed to a Linux server this is what kicks off the in-process
# APScheduler job from whatever time was last saved. See scheduler.py.
scheduler.start()

# A stable secret key is required so that signed session cookies stay valid
# across app restarts -- if this changed every time the app started, every
# signed-in user would be logged out whenever the server restarted. It's
# generated once (see auth.py's .env note) and read from .env from then on.
app.secret_key = os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32)

# How long someone stays signed in without touching the app. This is what
# makes "don't ask me to sign in again until I log out" actually work, even
# if the computer is restarted or the app isn't opened again for a while.
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(days=400)
app.config["SESSION_REFRESH_EACH_REQUEST"] = True

app.register_blueprint(auth.bp)


@app.context_processor
def inject_current_user():
    user = auth.current_user()
    # is_admin is exposed here (rather than computed inline in base.html)
    # so the template never has to know the admin's email or import auth
    # itself -- it just checks a plain boolean, same as current_user.
    # user_streak is injected globally (not just on index()) so the sidebar
    # can show a small streak badge on every page, not only the dashboard.
    user_streak = streaks.get_streak(user["id"]) if user else None
    # user_badges: the permanent 10/50/100/200/500-day trophy case (see
    # streaks.get_badges). Injected globally too, same reasoning as
    # user_streak, even though today it's only rendered on the dashboard.
    user_badges = streaks.get_badges(user["id"]) if user else None
    next_milestone = streaks.get_next_milestone(user["id"]) if user else None
    user_achievements, achievement_summary = achievements.get_achievements(user["id"]) if user else ([], None)
    return {
        "current_user": user,
        "is_admin": auth.is_admin(user),
        "user_streak": user_streak,
        "user_badges": user_badges,
        "next_milestone": next_milestone,
        "user_achievements": user_achievements,
        "achievement_summary": achievement_summary,
    }


# Per-user in-memory cache. Keyed by user id so two different signed-in
# people never see each other's cached weak topics / notes / paper /
# solutions / in-progress run id. This only caches the current session's
# scratch work -- the durable, cross-restart data lives in history.db and
# tracker.db, both now keyed by user_id too.
state = defaultdict(dict)


def get_state():
    user = auth.current_user()
    return state[user["id"]]


@app.after_request
def add_no_cache_headers(response):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    return response


@app.errorhandler(ss.QuotaExceededError)
def handle_quota_exceeded(error):
    return render_template(
        "error.html",
        title="Daily AI quota reached",
        message=str(error),
        back_href="/",
        back_label="Back to Dashboard",
    ), 429


@app.errorhandler(ss.ModelOverloadedError)
def handle_model_overloaded(error):
    return render_template(
        "error.html",
        title="Gemini is busy right now",
        message=str(error),
        back_href="/",
        back_label="Back to Dashboard",
    ), 503


@app.errorhandler(ss.NetworkError)
def handle_network_error(error):
    return render_template(
        "error.html",
        title="Couldn't reach the AI service",
        message=str(error),
        back_href="/",
        back_label="Back to Dashboard",
    ), 503


def _check_usage_budget(user, call_count=1):
    """
    Call this right before making any real AI provider call, with
    call_count set to how many provider calls that generation is about to
    make (1 for most actions, up to 9 for a multi-bucket Custom Paper).
    Raises ss.QuotaExceededError -- the same error the app already shows a
    friendly "Daily AI quota reached" page/JSON error for everywhere else --
    if either this person's own daily allowance or the app-wide daily safety
    budget would be exceeded, so the request is stopped BEFORE it spends a
    real provider call.

    The admin account is exempt from its own per-user allowance (so testing
    the app never gets in the admin's way -- see auth.is_admin), but never
    from the global budget: nothing can call a provider that's genuinely out
    of quota for the day, admin included.
    """
    if not auth.is_admin(user) and usage.get_user_count(user["id"]) >= DAILY_GENERATIONS_PER_USER:
        raise ss.QuotaExceededError(
            f"You've used all {DAILY_GENERATIONS_PER_USER} of your free generations for today. "
            "Your limit resets at midnight -- thanks for your patience!"
        )
    if usage.get_global_count() + call_count > DAILY_GLOBAL_CALL_BUDGET:
        raise ss.QuotaExceededError(
            "Solvestreak is seeing unusually high demand right now and has paused new generations "
            "to protect everyone's daily AI quota. Please try again tomorrow."
        )


def get_weak_topics_cached(refresh=False):
    user = auth.current_user()
    user_state = get_state()

    leetcode_username = user["leetcode_username"]
    gfg_username = user["gfg_username"]
    if not leetcode_username and not gfg_username:
        # Nobody's connected a coding profile for this account yet --
        # LeetCode or GeeksforGeeks, either one is enough -- don't crash,
        # just show the normal "nothing to show yet" empty state until they
        # add one (or both) in Settings.
        user_state["weak_topics"] = []
        user_state["topics_tracked"] = 0
        user_state["tracked_topics"] = []
        return user_state["weak_topics"]

    if refresh or "weak_topics" not in user_state:
        # Each platform is fetched and failed independently -- someone with
        # both connected shouldn't lose their LeetCode-derived weak topics
        # just because GFG's unofficial, no-SLA API had a bad moment (or
        # vice versa). merge_topic_lists sums per-topic counts across
        # whichever source(s) actually came back.
        topic_lists = []
        if leetcode_username:
            try:
                topic_lists.append(ss.fetch_leetcode_data(leetcode_username))
            except Exception as e:
                print(f"LeetCode fetch failed for {leetcode_username!r}: {e}")
        if gfg_username:
            try:
                topic_lists.append(ss.fetch_gfg_data(gfg_username))
            except Exception as e:
                print(f"GeeksforGeeks fetch failed for {gfg_username!r}: {e}")
        topics = ss.merge_topic_lists(*topic_lists)
        ss.save_to_tracker(topics, user["id"])
        stored_topics = ss.get_topics_from_tracker(user["id"])
        raw_weakest = ss.get_weak_topics(stored_topics, n=3)
        missed = history.get_recently_missed_topics(user["id"], limit=3)
        user_state["weak_topics"] = _blend_weak_topics(missed, raw_weakest, n=3)
        # The total number of distinct LeetCode topics this account has any
        # solve data for (not just the weak ones picked above) -- shown as
        # the "Topics Tracked" stat on the dashboard.
        user_state["topics_tracked"] = len(stored_topics)
        # The full (tag_name, problems_solved) list, most-solved first --
        # shown in the "Topics Tracked" detail popup on the dashboard so a
        # user can see every topic behind that count, not just the number.
        user_state["tracked_topics"] = sorted(stored_topics, key=lambda t: t[1], reverse=True)
    return user_state["weak_topics"]


def _blend_weak_topics(missed_topics, raw_weakest, n=3):
    """
    Closes the loop between what a user says they got wrong (the
    Correct/Incorrect marks on the Solutions page) and what gets picked as
    their next weak topics, instead of relying purely on raw LeetCode
    solve counts. Self-reported missed topics are prioritized first (most
    recently missed first), then backfilled with the raw LeetCode-weakest
    topics to fill out to n -- so a topic someone is actively struggling
    with keeps resurfacing even if their LeetCode solve count for it looks
    fine.
    """
    blended = []
    for topic in missed_topics + raw_weakest:
        if topic not in blended:
            blended.append(topic)
        if len(blended) >= n:
            break
    return blended[:n]


def get_current_run_id():
    user_state = get_state()
    if "current_run_id" not in user_state:
        user = auth.current_user()
        user_state["current_run_id"] = history.start_run(
            user_state.get("weak_topics", []), user["id"]
        )
    return user_state["current_run_id"]


def get_notes_cached():
    user_state = get_state()
    if "notes" not in user_state:
        user = auth.current_user()
        _check_usage_budget(user)
        weak_topics = get_weak_topics_cached()
        user_state["notes"] = ss.generate_topic_notes(weak_topics)
        usage.record_usage(user["id"], 1)
        history.update_run(get_current_run_id(), notes=user_state["notes"])
    return user_state["notes"]


def get_paper_cached():
    """
    Generates today's practice paper AND its solutions together, in one
    shot -- every paper from now on gets its solutions written at the same
    time it's generated (for every account, not just whoever's session
    triggers it), so it always shows up in History -> Practice Papers with
    its "Download with Solutions" button already available, with nothing
    left to separately "View Solutions" into existence later. See
    get_solutions_cached below, which now just reads what this already
    produced.

    Still only costs 1 of the user's own daily generations -- actually an
    improvement over the old two-visit flow (1 for the paper, then another
    1 later for "View Solutions"), since usage.record_usage always adds
    exactly 1 to a user's own daily count no matter how many real provider
    calls that one action made (the same convention a multi-bucket Custom
    Paper already relies on). What DOES go up is the shared global call
    budget, correctly charged for both real provider calls via
    _check_usage_budget(user, 2) / usage.record_usage(user["id"], 2) --
    paper and solutions are still two separate, sequential calls (the
    solutions prompt needs the paper's own problems as input, so they
    can't run concurrently the way a Custom Paper's independent buckets
    do), just both checked/charged together as one atomic unit.

    Both halves succeed or neither is cached/persisted: user_state["paper"]
    is only ever set below after generate_solutions has already succeeded,
    so a failure partway through (quota/overload/network error) never
    leaves a paper cached in memory with no solutions and nothing saved to
    history -- the next request just retries both from scratch.
    """
    user_state = get_state()
    if "paper" not in user_state:
        user = auth.current_user()
        _check_usage_budget(user, 2)
        weak_topics = get_weak_topics_cached()
        new_paper = ss.generate_practice_paper(weak_topics)
        new_solutions = ss.generate_solutions(new_paper)
        usage.record_usage(user["id"], 2)
        user_state["paper"] = new_paper
        user_state["solutions"] = new_solutions
        history.update_run(get_current_run_id(), paper=new_paper, solutions=new_solutions)
    return user_state["paper"]


def get_solutions_cached():
    """
    get_paper_cached() above now generates and caches a paper's solutions
    in the same call that generates the paper itself, so this just makes
    sure that's happened (covers /solutions being hit directly, e.g. a
    stale bookmark, without a prior /paper visit this session) and returns
    what it already produced -- there's no longer a separate AI call or
    usage charge made from here.
    """
    user_state = get_state()
    if "solutions" not in user_state:
        get_paper_cached()
    return user_state["solutions"]


@app.route("/")
@auth.login_required
def index():
    user = auth.current_user()
    weak_topics = get_weak_topics_cached(refresh=True)
    return render_template(
        "index.html",
        weak_topics=weak_topics,
        active_step="topics",
        no_coding_profile_connected=not user["leetcode_username"] and not user["gfg_username"],
        topics_tracked=get_state().get("topics_tracked", 0),
        tracked_topics=get_state().get("tracked_topics", []),
        today_generations=usage.get_user_count(user["id"]),
        daily_generations_per_user=DAILY_GENERATIONS_PER_USER,
        is_admin_unlimited=auth.is_admin(user),
        weak_topic_frequency=history.get_weak_topic_frequency(user["id"], limit=5),
        best_mock_test=history.get_best_mock_test_attempt(user["id"]),
    )


@app.route("/badges")
@app.route("/achievements")
@auth.login_required
def badges():
    # user_badges/user_streak (the streak-medal grid) are already injected
    # into every template by inject_current_user() above and stay untouched.
    # achievement_categories groups that SAME 56-badge get_achievements()
    # suite (also already injected globally as user_achievements, used
    # as-is by the dashboard teaser and by _badge_grid.html's "the-chosen-
    # one" bolt-on) by theme instead of rarity tier, specifically for this
    # page -- see achievements.get_achievement_gallery.
    user = auth.current_user()
    achievement_categories, gallery_summary = achievements.get_achievement_gallery(user["id"])
    return render_template(
        "badges.html",
        achievement_categories=achievement_categories,
        gallery_summary=gallery_summary,
    )


@app.route("/themes")
@auth.login_required
def themes():
    # Colour theme, cursor effects and interface effects all live here now
    # (moved out of Settings) -- current_user is already injected into every
    # template by inject_current_user() above, so this page needs nothing else.
    return render_template("themes.html")


@app.route("/notes", methods=["GET", "POST"])
@auth.login_required
def notes():
    notes_data = get_notes_cached()
    user = auth.current_user()
    return render_template(
        "notes.html",
        notes=notes_data,
        active_step="notes",
        run_id=get_state().get("current_run_id"),
        note_folders=history.get_note_folders(user["id"]),
    )


@app.route("/paper", methods=["GET", "POST"])
@auth.login_required
def paper():
    paper_data = get_paper_cached()
    return render_template(
        "paper.html", paper=paper_data, active_step="paper", run_id=get_state().get("current_run_id")
    )


@app.route("/solutions", methods=["GET", "POST"])
@auth.login_required
def solutions():
    solutions_data = get_solutions_cached()
    user = auth.current_user()
    run_id = get_state().get("current_run_id")
    paper_data = get_state().get("paper") or {}
    topic_by_id = {p["id"]: p.get("topic") for p in paper_data.get("problems", [])}
    prior_grades = history.get_question_results_for_run(run_id, user["id"]) if run_id else {}
    return render_template(
        "solutions.html",
        solutions=solutions_data,
        active_step="solutions",
        run_id=run_id,
        topic_by_id=topic_by_id,
        prior_grades=prior_grades,
    )


@app.route("/paper/mock-test/finish", methods=["POST"])
@auth.login_required
def finish_mock_test():
    """
    Records one timed mock-test attempt (see the Start Timed Mock Test /
    Finish Test flow on paper.html + its app.js timer). The timer itself
    runs entirely client-side -- this is only called once, when the user
    clicks Finish, with the elapsed time the client already computed from
    its own start timestamp. Trusting the client's elapsed time here is a
    deliberate tradeoff: this is a personal practice stat, not something
    that gates access or a shared leaderboard, so there's nothing to gain
    by a user lying to themselves about their own time.
    """
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    run_id = data.get("run_id")
    duration_minutes = data.get("duration_minutes")
    elapsed_seconds = data.get("elapsed_seconds")

    if run_id is None or duration_minutes is None or elapsed_seconds is None:
        return {"error": "Missing run_id, duration_minutes, or elapsed_seconds."}, 400
    if history.get_run(run_id, user["id"]) is None:
        return {"error": "Run not found."}, 404

    try:
        duration_minutes = int(duration_minutes)
        elapsed_seconds = int(elapsed_seconds)
    except (TypeError, ValueError):
        return {"error": "duration_minutes and elapsed_seconds must be numbers."}, 400
    if elapsed_seconds < 0 or duration_minutes <= 0:
        return {"error": "Invalid duration/elapsed time."}, 400

    within_time_limit = elapsed_seconds <= duration_minutes * 60
    history.record_mock_test_attempt(user["id"], run_id, duration_minutes, elapsed_seconds, within_time_limit)
    return {"ok": True, "within_time_limit": within_time_limit}


# Which page labels FocusTracker (app.js) is allowed to report under --
# kept in sync by hand with the data-focus-page markers in
# notes.html/paper.html/solutions.html/paper_redo.html. A request for any
# other value is rejected rather than silently stored, so a stray or
# tampered label can't pollute get_focus_summary_for_run's aggregates.
_FOCUS_PAGES = {"notes", "paper", "solutions", "paper_redo"}


@app.route("/focus/report", methods=["POST"])
@auth.login_required
def report_focus():
    """
    Logs one chunk of focus/away time for a Notes/Paper/Solutions/Redo
    page visit -- see FocusTracker in app.js, which calls this via
    navigator.sendBeacon (falling back to a keepalive fetch) every time
    the tab is hidden, plus once more on pagehide as a safety net, each
    time resetting its own counters so chunks never overlap.

    IMPORTANT ON WHAT THIS CAN ACTUALLY DETECT: this is built entirely on
    the browser's Page Visibility API. It can only tell whether
    Solvestreak's OWN TAB lost visibility/focus -- switching to another
    browser tab, switching to a different application, or minimizing the
    window are all indistinguishable "hidden" events from here. It never
    sees what application or window someone switched to, and it has no
    visibility into anything else running on their computer. Treat
    away_seconds/away_count as "time this tab wasn't the visible one,"
    never as evidence of what someone was doing instead.
    """
    user = auth.current_user()
    data = request.get_json(silent=True)
    if data is None:
        # sendBeacon's Blob carries its own Content-Type, but some older
        # browsers/extensions can still land here without one Flask
        # recognizes -- force a parse of the raw body rather than
        # rejecting a perfectly good beacon over a missing header.
        data = request.get_json(force=True, silent=True) or {}

    run_id = data.get("run_id")
    page = data.get("page")
    if run_id is None or page not in _FOCUS_PAGES:
        return {"error": "Missing or invalid run_id/page."}, 400
    if history.get_run(run_id, user["id"]) is None:
        return {"error": "Run not found."}, 404

    try:
        visible_seconds = max(0, int(data.get("visible_seconds") or 0))
        away_seconds = max(0, int(data.get("away_seconds") or 0))
        away_count = max(0, int(data.get("away_count") or 0))
    except (TypeError, ValueError):
        return {"error": "visible_seconds/away_seconds/away_count must be numbers."}, 400

    # A chunk with nothing in it (can happen if the tab is hidden twice in
    # quick succession, e.g. two rapid alt-tabs) isn't worth a row.
    if visible_seconds == 0 and away_seconds == 0:
        return {"ok": True, "skipped": True}

    history.record_focus_session(user["id"], run_id, page, visible_seconds, away_seconds, away_count)
    return {"ok": True}


@app.route("/solutions/grade", methods=["POST"])
@auth.login_required
def grade_solution():
    """
    Mark one practice-paper question correct/incorrect (see the
    Correct/Incorrect buttons on solutions.html). This is what feeds
    get_recently_missed_topics / _blend_weak_topics above -- the actual
    "closing the loop" step, separate from raw LeetCode solve counts.
    Called via fetch() from app.js, not a full page submit, so marking a
    question doesn't reload the whole Solutions page.
    """
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    run_id = data.get("run_id")
    problem_id = data.get("problem_id")
    topic = data.get("topic")
    correct = data.get("correct")

    if run_id is None or problem_id is None or correct is None:
        return {"ok": False, "error": "Missing run_id, problem_id, or correct."}, 400
    if history.get_run(run_id, user["id"]) is None:
        # Not this user's run (or it doesn't exist) -- don't let a crafted
        # request grade someone else's history.
        return {"ok": False, "error": "Run not found."}, 404

    # Logs this grade to achievements.py's own append-only history table,
    # which several Achievement Gallery badges (I Swear I Knew This, Reborn
    # in Logic, Immortal Phoenix -- see get_achievements' failed_then_solved
    # calculation) are already written to read from "wrong, then later
    # right" on the same problem. That table has existed since the 56-badge
    # suite was built, but nothing was writing to it yet, so those 3 badges
    # could never actually unlock. This is the missing write side -- purely
    # additive, never touches AI quota, and doesn't change this route's
    # existing response.
    achievements.record_question_result_attempt(user["id"], run_id, int(problem_id), topic, bool(correct))
    history.record_question_result(user["id"], run_id, int(problem_id), topic, bool(correct))
    return {"ok": True}


def _resolve_try_it_paper(user, data):
    """
    Finds the right set of problems for /paper/grade-attempt and
    /paper/hint to grade against: today's live in-memory paper by default,
    or a specific past one when the request carries a run_id -- that's how
    a Redo page (see /history/papers/<run_id>/redo) gets its own attempts
    graded against THAT paper instead of whatever's currently loaded on the
    live /paper page, even though both pages post to the same two routes.

    Returns (problems_list_or_None, error_response_or_None) -- the caller
    returns error_response_or_None as-is when it isn't None.
    """
    run_id = data.get("run_id")
    if run_id is not None:
        try:
            run = history.get_run(int(run_id), user["id"])
        except (TypeError, ValueError):
            run = None
        if run is None or not run.get("paper") or not run["paper"].get("problems"):
            return None, ({"error": "That saved paper couldn't be found."}, 404)
        return run["paper"]["problems"], None

    paper = get_state().get("paper")
    if not paper or not paper.get("problems"):
        return None, ({"error": "No practice paper loaded. Generate one first."}, 404)
    return paper["problems"], None


@app.route("/paper/grade-attempt", methods=["POST"])
@auth.login_required
def grade_attempt():
    """
    AI-judges one "Try it yourself" submission (see paper.html, and its
    Redo variant paper_redo.html for a past paper from History) against its
    practice-paper problem and returns a verdict + short feedback. Called
    via fetch() from app.js, not a full page submit.

    Deliberately ephemeral -- nothing about the attempt or its verdict is
    persisted anywhere (unlike /solutions/grade above, which records a
    lasting correct/incorrect mark). This is a quick learning check before
    viewing the real solutions, not a graded record, so there's nothing to
    look back on later by design. It does cost one of this person's daily
    AI generations per submission, same shared budget as Notes/Paper/
    Solutions, since grading an open-ended answer is itself a real AI call
    -- see grade_attempt() in solvestreak.py for why there's no cheaper way
    to do this than for the well-defined MCQ/short/long answer types above.
    """
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    problem_id = data.get("problem_id")
    answer = (data.get("answer") or "").strip()

    if problem_id is None:
        return {"error": "Missing problem_id."}, 400
    if not answer:
        return {"error": "Write something before submitting."}, 400

    problems, error = _resolve_try_it_paper(user, data)
    if error:
        return error

    problem = next((p for p in problems if p.get("id") == int(problem_id)), None)
    if problem is None:
        return {"error": "That problem isn't part of this paper."}, 404

    try:
        _check_usage_budget(user)
        result = ss.grade_attempt(problem, answer)
        usage.record_usage(user["id"], 1)
    except ss.QuotaExceededError as e:
        return {"error": str(e)}, 429
    except ss.ModelOverloadedError as e:
        return {"error": str(e)}, 503
    except ss.NetworkError as e:
        return {"error": str(e)}, 503
    except Exception as e:
        _log_unexpected_error("grade_attempt", e)
        return {"error": "Couldn't grade that right now. Please try again."}, 500

    return result


@app.route("/paper/hint", methods=["POST"])
@auth.login_required
def paper_hint():
    """
    Gives one progressively-specific hint for a "Try it yourself" problem
    the learner just got marked wrong on, after they explicitly asked for
    it via the hint prompt shown in paper.html / app.js. At most 2 hints
    are ever offered per problem -- enforced client-side, but hint_number
    is still validated here too so a stray request can't rack up extra
    calls.

    Same deliberately-ephemeral, same-shared-daily-quota pattern as
    /paper/grade-attempt above -- see generate_hint() in solvestreak.py.
    """
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    problem_id = data.get("problem_id")
    answer = (data.get("answer") or "").strip()

    try:
        hint_number = int(data.get("hint_number"))
    except (TypeError, ValueError):
        return {"error": "Missing hint_number."}, 400

    if problem_id is None:
        return {"error": "Missing problem_id."}, 400
    if hint_number not in (1, 2):
        return {"error": "Only 2 hints are available per problem."}, 400
    if not answer:
        return {"error": "Write something before asking for a hint."}, 400

    problems, error = _resolve_try_it_paper(user, data)
    if error:
        return error

    problem = next((p for p in problems if p.get("id") == int(problem_id)), None)
    if problem is None:
        return {"error": "That problem isn't part of this paper."}, 404

    try:
        _check_usage_budget(user)
        result = ss.generate_hint(problem, answer, hint_number)
        usage.record_usage(user["id"], 1)
        try:
            achievements.record_problem_hint(user["id"], data.get("run_id"), int(problem_id), hint_number)
        except Exception:
            pass
    except ss.QuotaExceededError as e:
        return {"error": str(e)}, 429
    except ss.ModelOverloadedError as e:
        return {"error": str(e)}, 503
    except ss.NetworkError as e:
        return {"error": str(e)}, 503
    except Exception as e:
        _log_unexpected_error("generate_hint", e)
        return {"error": "Couldn't get a hint right now. Please try again."}, 500

    return result


@app.route("/deadline/complete-task", methods=["POST"])
@auth.login_required
def complete_deadline_task():
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    task_name = data.get("task_name") or "Deadline Study Task"
    deadline_iso = data.get("deadline_iso")
    if not deadline_iso:
        return {"ok": False, "error": "Missing deadline_iso"}, 400
    achievements.record_deadline_task_completion(user["id"], task_name, deadline_iso)
    return {"ok": True}

@app.route("/deadline", methods=["GET", "POST"])
@auth.login_required
def deadline():
    user = auth.current_user()

    if request.method == "GET":
        calendar_error = None
        try:
            candidates = ss.fetch_calendar_candidates(user["id"])
        except Exception as e:
            # The "Upcoming Deadlines" list is a nice-to-have alongside the
            # form, not something that should take the whole page down if
            # Calendar access isn't set up yet or the connection drops.
            candidates = []
            calendar_error = str(e)
        return render_template(
            "deadline_form.html",
            active_step="plan",
            candidates=candidates,
            calendar_error=calendar_error,
        )

    deadline_str = request.form.get("deadline")
    topics_str = request.form.get("topics")
    plan_name = (request.form.get("plan_name") or "").strip()
    deadline_date = ss.date.fromisoformat(deadline_str)
    topics = [t.strip() for t in topics_str.split(",") if t.strip()]

    if deadline_date < ss.date.today():
        return "That deadline is in the past. Go back and choose a future date."

    if not topics:
        return "No topics entered. Go back and enter at least one topic."

    skeleton, calendar_note = ss.build_day_skeleton(deadline_date, user["id"])
    if calendar_note:
        # Calendar wasn't connected / couldn't be read -- the plan still
        # gets built (every day just comes back "free"), but say so instead
        # of silently pretending nothing was wrong.
        flash(calendar_note, "error")

    if not any(d["status"] == "free" for d in skeleton):
        return "No free days found before your deadline."

    ss.assign_topics_to_days(skeleton, topics)
    plan_data = ss.generate_deadline_plan_content(skeleton)

    plan_by_date = {p["date"]: p for p in plan_data["plan"]}
    for day in skeleton:
        if day["status"] == "free":
            p = plan_by_date.get(day["date"])
            if p:
                day["topic"] = p["topic"]
                day["task"] = p["task"]
            day["done"] = False

    # Every generated plan is now saved (see the "Name this plan" field on
    # deadline_form.html) so it shows up again under History -> Plans with
    # its own per-day checkboxes and editable topic/task -- see
    # view_study_plan below. An unnamed plan still gets a sensible default
    # name rather than staying blank in that list.
    if not plan_name:
        plan_name = f"Plan for {deadline_date.isoformat()}"
    plan_id = history.save_study_plan(user["id"], plan_name, deadline_date.isoformat(), topics, skeleton)

    return redirect(url_for("view_study_plan", plan_id=plan_id))


@app.route("/history/plans")
@auth.login_required
def history_plans():
    user = auth.current_user()
    plans = history.get_all_study_plans(user["id"])
    return render_template("history_plans.html", active_step="history", plans=plans)


@app.route("/history/plans/<int:plan_id>")
@auth.login_required
def view_study_plan(plan_id):
    user = auth.current_user()
    plan = history.get_study_plan(plan_id, user["id"])
    if plan is None:
        flash("Couldn't find that plan.", "error")
        return redirect(url_for("history_plans"))
    return render_template("plan.html", plan=plan, active_step="plan")


@app.route("/history/plans/<int:plan_id>/toggle-day", methods=["POST"])
@auth.login_required
def toggle_study_plan_day(plan_id):
    """Flips one free day's done checkbox on a saved plan (see plan.html's
    per-day checkbox / app.js). Busy days have nothing to check off, so
    this is only ever called for a day with status == "free"."""
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    day_date = data.get("date")
    if not day_date:
        return {"error": "Missing date."}, 400

    plan = history.get_study_plan(plan_id, user["id"])
    if plan is None:
        return {"error": "Plan not found."}, 404

    skeleton = plan["skeleton"]
    day = next((d for d in skeleton if d.get("date") == day_date), None)
    if day is None:
        return {"error": "That day isn't part of this plan."}, 404

    day["done"] = not day.get("done", False)
    history.update_study_plan_skeleton(plan_id, user["id"], skeleton)
    return {"ok": True, "done": day["done"]}


@app.route("/history/plans/<int:plan_id>/edit-day", methods=["POST"])
@auth.login_required
def edit_study_plan_day(plan_id):
    """
    Manually rewrites one day's topic/task text (see plan.html's per-day
    Edit button / app.js) -- e.g. to fold yesterday's unfinished topic into
    today's task by hand, since that's the editing style asked for here
    rather than an automatic "push to next day" rule.
    """
    user = auth.current_user()
    data = request.get_json(silent=True) or {}
    day_date = data.get("date")
    if not day_date:
        return {"error": "Missing date."}, 400

    topic = (data.get("topic") or "").strip()
    task = (data.get("task") or "").strip()

    plan = history.get_study_plan(plan_id, user["id"])
    if plan is None:
        return {"error": "Plan not found."}, 404

    skeleton = plan["skeleton"]
    day = next((d for d in skeleton if d.get("date") == day_date), None)
    if day is None:
        return {"error": "That day isn't part of this plan."}, 404
    if day.get("status") != "free":
        return {"error": "Busy days can't be edited."}, 400

    day["topic"] = topic
    day["task"] = task
    history.update_study_plan_skeleton(plan_id, user["id"], skeleton)
    return {"ok": True, "topic": topic, "task": task}


@app.route("/history/plans/<int:plan_id>/delete", methods=["POST"])
@auth.login_required
def delete_history_plan(plan_id):
    user = auth.current_user()
    changed = history.delete_study_plan(plan_id, user["id"])
    if not changed:
        flash("Couldn't find that plan.", "error")
    else:
        flash("Plan deleted.", "success")
    return redirect(url_for("history_plans"))


@app.route("/paper/custom/pdf", methods=["POST"])
@auth.login_required
def custom_paper_pdf():
    # This is a fetch()-driven endpoint, not a page render -- it returns
    # either a PDF or a small JSON error, never an HTML page, so the
    # Quota/Overload/Network error handlers above (which render error.html)
    # are deliberately bypassed here in favor of plain JSON the front-end
    # JS can show inline without leaving the Practice Paper page. Every
    # generation is also saved (flat list, no folders) so it shows up again
    # later under History -> Custom Papers.
    user = auth.current_user()
    data = request.get_json(silent=True) or {}

    topics_str = (data.get("topics") or "").strip()
    topics = [t.strip() for t in topics_str.split(",") if t.strip()]
    if not topics:
        return {"error": "Enter at least one topic."}, 400

    raw_counts = data.get("counts") or {}

    counts = {}
    total_questions = 0

    # mcq stays a flat count -- it isn't broken down by marks.
    raw_mcq = raw_counts.get("mcq")
    try:
        mcq_n = int(raw_mcq)
    except (TypeError, ValueError):
        mcq_n = 0
    if mcq_n > 0:
        mcq_n = min(mcq_n, 20)  # per-bucket cap
        counts["mcq"] = mcq_n
        total_questions += mcq_n

    # short/long are keyed by marks -- {"1": n, "2": n, "3": n} for short,
    # {"4": n, "5": n, "6": n, "7": n, "10": n} for long. Only keys in
    # ss._CUSTOM_MARKS_BY_TYPE are honored; anything else is ignored rather
    # than rejected, so a front-end quirk doesn't fail the whole request.
    for qtype, allowed_marks in ss._CUSTOM_MARKS_BY_TYPE.items():
        raw_bucket = raw_counts.get(qtype)
        if not isinstance(raw_bucket, dict):
            continue
        bucket = {}
        for marks in allowed_marks:
            raw_n = raw_bucket.get(str(marks), raw_bucket.get(marks))
            try:
                n = int(raw_n)
            except (TypeError, ValueError):
                n = 0
            if n > 0:
                n = min(n, 20)  # per-bucket cap
                bucket[str(marks)] = n
                total_questions += n
        if bucket:
            counts[qtype] = bucket

    if not counts:
        return {"error": "Check at least one question type and set how many questions."}, 400
    if total_questions > 40:
        return {"error": "That's a lot of questions for one paper -- try 40 or fewer total."}, 400

    include_or = bool(data.get("include_or"))

    difficulty = (data.get("difficulty") or "medium").strip().lower()
    if difficulty not in ss._CUSTOM_DIFFICULTIES:
        difficulty = "medium"

    try:
        duration_minutes = int(data.get("duration"))
    except (TypeError, ValueError):
        duration_minutes = 60
    if duration_minutes not in (30, 45, 60, 90, 120, 180):
        duration_minutes = 60

    try:
        theory_percent = int(data.get("theory_percent"))
    except (TypeError, ValueError):
        theory_percent = 50
    if theory_percent not in (20, 30, 40, 50, 60, 70, 80):
        theory_percent = 50

    # How many real provider calls this specific paper is about to make --
    # one per (type, marks) bucket, up to 9 for a fully-loaded paper -- so
    # the usage check below can weigh a big paper correctly against the
    # shared daily budget, not just count it as "one generation" like a
    # much cheaper single-call action would be.
    bucket_count = len(list(ss._iter_custom_buckets(counts)))

    try:
        _check_usage_budget(user, bucket_count)
        paper_data, solutions_data = ss.generate_custom_paper_and_solutions(
            topics, counts,
            difficulty=difficulty, duration_minutes=duration_minutes, theory_percent=theory_percent,
            include_or=include_or,
        )
        usage.record_usage(user["id"], bucket_count)
    except ss.QuotaExceededError as e:
        return {"error": str(e)}, 429
    except ss.ModelOverloadedError as e:
        return {"error": str(e)}, 503
    except ss.NetworkError as e:
        return {"error": str(e)}, 503
    except Exception as e:
        # Anything else -- a provider returning a shape the parser/PDF
        # builder didn't expect, etc. -- shouldn't come back as Flask's raw
        # debug page (the front-end can't show that usefully, and it hides
        # what actually happened). Log it and give a clear, generic message
        # instead; see _log_unexpected_error.
        _log_unexpected_error("generate_custom_paper_and_solutions", e)
        return {"error": "Something went wrong generating the paper. Please try again -- if it keeps happening, try a smaller or simpler paper."}, 500

    try:
        pdf_bytes = history.build_custom_paper_pdf(
            topics, counts, paper_data, solutions_data,
            difficulty=difficulty, duration_minutes=duration_minutes, theory_percent=theory_percent,
        )
        # paper_data/solutions_data are also kept as structured JSON (not
        # just the PDF) so this custom paper can be Redone later from
        # History -- see /history/custom-papers/<id>/redo below.
        history.save_custom_paper(user["id"], topics, counts, pdf_bytes, paper_data, solutions_data)
    except Exception as e:
        _log_unexpected_error("build_custom_paper_pdf/save_custom_paper", e)
        return {"error": "Your paper was generated but something went wrong building the PDF. Please try again."}, 500

    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name="custom_practice_paper.pdf",
    )


@app.route("/notes/custom/pdf", methods=["POST"])
@auth.login_required
def custom_notes_pdf():
    # Same fetch()-driven, JSON-error pattern as /paper/custom/pdf. Unlike
    # the custom paper though, every generation here is also saved to the
    # database (folder_id included) so it shows up again later under
    # History -> Custom Notes -> that subject folder.
    user = auth.current_user()
    data = request.get_json(silent=True) or {}

    topics_str = (data.get("topics") or "").strip()
    topics = [t.strip() for t in topics_str.split(",") if t.strip()]
    if not topics:
        return {"error": "Enter at least one topic."}, 400
    if len(topics) > 30:
        return {"error": "That's a lot of topics for one set of notes -- try 30 or fewer."}, 400

    folder_id = data.get("folder_id")
    if folder_id in ("", None, "uncategorized"):
        folder_id = None
    else:
        try:
            folder_id = int(folder_id)
        except (TypeError, ValueError):
            folder_id = None
        else:
            # Ignore a folder id that doesn't exist / isn't this user's --
            # falls back to Uncategorized rather than erroring out.
            if history.get_note_folder(folder_id, user["id"]) is None:
                folder_id = None

    try:
        _check_usage_budget(user)
        notes_data = ss.generate_custom_notes(topics)
        usage.record_usage(user["id"], 1)
    except ss.QuotaExceededError as e:
        return {"error": str(e)}, 429
    except ss.ModelOverloadedError as e:
        return {"error": str(e)}, 503
    except ss.NetworkError as e:
        return {"error": str(e)}, 503

    pdf_bytes = history.build_custom_notes_pdf(topics, notes_data)
    history.save_custom_notes(user["id"], folder_id, topics, notes_data, pdf_bytes)

    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name="custom_notes.pdf",
    )


@app.route("/history")
@auth.login_required
def history_page():
    user = auth.current_user()
    return render_template(
        "history.html",
        active_step="history",
        papers_count=history.count_runs_with(user["id"], "paper"),
        coding_notes_count=history.count_runs_with(user["id"], "notes"),
        custom_notes_count=history.count_all_custom_notes(user["id"]),
        custom_papers_count=history.count_custom_papers(user["id"]),
        plans_count=history.count_study_plans(user["id"]),
    )


@app.route("/history/papers")
@auth.login_required
def history_papers():
    user = auth.current_user()
    runs = history.get_runs_with(user["id"], "paper")
    for run in runs:
        run["focus_summary"] = history.get_focus_summary_for_run(run["id"], user["id"])
    return render_template(
        "history_list.html",
        active_step="history",
        runs=runs,
        list_title="Practice Papers",
        list_subtitle="Every practice paper generated from your weak topics, newest first.",
        empty_title="No practice papers yet.",
        empty_message="Generate a practice paper from the Notes or Paper tab to see it here.",
        delete_endpoint="delete_history_paper",
        redo_endpoint="redo_history_paper",
        pdf_plain_endpoint="history_paper_pdf",
        pdf_with_solutions_endpoint="history_paper_pdf_with_solutions",
    )


@app.route("/history/papers/<int:run_id>/delete", methods=["POST"])
@auth.login_required
def delete_history_paper(run_id):
    user = auth.current_user()
    changed = history.delete_run_field(run_id, user["id"], "paper")
    if not changed:
        flash("Couldn't find that practice paper.", "error")
    else:
        flash("Practice paper deleted.", "success")
    return redirect(url_for("history_papers"))


@app.route("/history/papers/<int:run_id>/redo")
@auth.login_required
def redo_history_paper(run_id):
    """Reopens a past normal (LeetCode-style) practice paper exactly like
    the live /paper page's "Try it yourself" box, but grading against the
    saved run's problems (via run_id / _resolve_try_it_paper) rather than
    today's live paper. The full problems JSON is already persisted on the
    run, so there's nothing to regenerate here."""
    user = auth.current_user()
    run = history.get_run(run_id, user["id"])
    if run is None or not run.get("paper") or not run["paper"].get("problems"):
        flash("Couldn't find that practice paper.", "error")
        return redirect(url_for("history_papers"))
    return render_template(
        "paper_redo.html",
        active_step="paper",
        run_id=run_id,
        problems=run["paper"]["problems"],
    )


@app.route("/history/papers/<int:run_id>/pdf")
@auth.login_required
def history_paper_pdf(run_id):
    """Practice-paper-only download (no solutions) -- one of the two
    buttons on History -> Practice Papers, and the link paper_redo.html's
    header uses so redoing a paper can never download its way to the
    answers. See history.build_paper_pdf."""
    user = auth.current_user()
    run_data = history.get_run(run_id, user["id"])
    if run_data is None or not run_data.get("paper"):
        return "Practice paper not found.", 404
    pdf_bytes = history.build_paper_pdf(run_data, include_solutions=False)
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"practice_paper_{run_id}.pdf",
    )


@app.route("/history/papers/<int:run_id>/pdf-with-solutions")
@auth.login_required
def history_paper_pdf_with_solutions(run_id):
    """Practice-paper-plus-solutions download, solutions appended at the
    end -- the other of the two History -> Practice Papers buttons. Falls
    back to the paper-only PDF (handled inside build_paper_pdf) if this
    particular run never had solutions generated for it."""
    user = auth.current_user()
    run_data = history.get_run(run_id, user["id"])
    if run_data is None or not run_data.get("paper"):
        return "Practice paper not found.", 404
    pdf_bytes = history.build_paper_pdf(run_data, include_solutions=True)
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"practice_paper_with_solutions_{run_id}.pdf",
    )


@app.route("/history/notes")
@auth.login_required
def history_notes():
    user = auth.current_user()
    runs = history.get_runs_with(user["id"], "notes")
    for run in runs:
        run["focus_summary"] = history.get_focus_summary_for_run(run["id"], user["id"])
    return render_template(
        "history_list.html",
        active_step="history",
        runs=runs,
        list_title="Coding Notes",
        list_subtitle="Your daily auto-generated topic notes, added to every day, newest first.",
        empty_title="No coding notes yet.",
        empty_message="Generate notes from the Dashboard to see them here.",
        delete_endpoint="delete_history_note",
    )


@app.route("/history/notes/<int:run_id>/delete", methods=["POST"])
@auth.login_required
def delete_history_note(run_id):
    user = auth.current_user()
    changed = history.delete_run_field(run_id, user["id"], "notes")
    if not changed:
        flash("Couldn't find that set of coding notes.", "error")
    else:
        flash("Coding notes deleted.", "success")
    return redirect(url_for("history_notes"))


@app.route("/history/custom-papers")
@auth.login_required
def history_custom_papers():
    user = auth.current_user()
    papers = history.get_all_custom_papers(user["id"])
    for p in papers:
        p["composition"] = history.format_custom_paper_composition(p["counts"])
    return render_template(
        "history_custom_papers.html",
        active_step="history",
        papers=papers,
    )


@app.route("/history/custom-papers/pdf/<int:paper_id>")
@auth.login_required
def history_custom_paper_pdf(paper_id):
    user = auth.current_user()
    pdf_bytes = history.get_custom_paper_pdf(paper_id, user["id"])
    if pdf_bytes is None:
        return "Paper not found.", 404
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"custom_practice_paper_{paper_id}.pdf",
    )


@app.route("/history/custom-papers/<int:paper_id>/delete", methods=["POST"])
@auth.login_required
def delete_history_custom_paper(paper_id):
    user = auth.current_user()
    changed = history.delete_custom_paper(paper_id, user["id"])
    if not changed:
        flash("Couldn't find that custom paper.", "error")
    else:
        flash("Custom paper deleted.", "success")
    return redirect(url_for("history_custom_papers"))


def _custom_paper_answerable_items(paper):
    """
    Flattens a saved custom paper's questions into one "answerable item"
    per thing the learner can actually submit an answer for: one for each
    main question, plus a separate one for each question's "or_alternative"
    when present (mcq questions never have one -- see
    generate_custom_paper_and_solutions in solvestreak.py). Each item's id
    is a string: "3" for question 3's main version, "3-or" for its OR
    alternative -- used by custom_paper_redo.html / app.js and by the two
    grading routes below to find their way back to the right question.

    Deliberately includes only question text/options/topic/marks/code --
    never correct_option, explanation, or answer -- so the redo page never
    ships the right answer to the client; that only ever comes back inside
    a grading response, after a submission.
    """
    def _mcq_option_list(raw_options):
        # Pairs each option's text with its letter (A/B/C/D) for the radio
        # button's value -- reuses history._MCQ_LEADING_OPTION_RE so this
        # stays in sync with however robustly the PDF already parses
        # "A) ...", "Option B)...", etc. Falls back to A/B/C/D by position
        # if a given option's text doesn't start with a recognizable letter.
        out = []
        for i, opt in enumerate(raw_options or []):
            match = history._MCQ_LEADING_OPTION_RE.match(opt)
            letter = match.group(1).upper() if match else chr(65 + i)
            out.append({"letter": letter, "text": opt})
        return out

    items = []
    for q in paper.get("questions", []):
        items.append({
            "item_id": str(q["id"]),
            "type": q.get("type"),
            "topic": q.get("topic"),
            "marks": q.get("marks"),
            "question": q.get("question"),
            "options": _mcq_option_list(q.get("options")) if q.get("type") == "mcq" else None,
            "code": q.get("code"),
        })
        or_alt = q.get("or_alternative")
        if isinstance(or_alt, dict):
            items.append({
                "item_id": f"{q['id']}-or",
                "type": q.get("type"),
                "topic": or_alt.get("topic") or q.get("topic"),
                "marks": q.get("marks"),
                "question": or_alt.get("question"),
                "options": None,
                "code": or_alt.get("code"),
            })
    return items


def _find_custom_question_and_solution(paper, solutions, item_id):
    """
    Resolves one item_id (see _custom_paper_answerable_items above) back to
    (question_text, question_dict, solution_dict) for grading -- solution_dict
    is the OR-alternative's own {"answer": ...} (or {"correct_option",
    "explanation"} for mcq) sub-dict when item_id ends in "-or", otherwise
    the top-level solution entry. Returns (None, None, None) if item_id
    doesn't match anything on this paper.
    """
    is_or = isinstance(item_id, str) and item_id.endswith("-or")
    base_id_str = item_id[:-3] if is_or else item_id
    try:
        base_id = int(base_id_str)
    except (TypeError, ValueError):
        return None, None, None

    question = next((q for q in paper.get("questions", []) if q.get("id") == base_id), None)
    if question is None:
        return None, None, None
    solution = next((s for s in solutions.get("solutions", []) if s.get("id") == base_id), None)
    if solution is None:
        return None, None, None

    if is_or:
        or_alt_q = question.get("or_alternative")
        or_alt_s = solution.get("or_alternative") if isinstance(solution, dict) else None
        if not isinstance(or_alt_q, dict) or not isinstance(or_alt_s, dict):
            return None, None, None
        return or_alt_q.get("question"), or_alt_q, or_alt_s

    return question.get("question"), question, solution


@app.route("/history/custom-papers/<int:paper_id>/redo")
@auth.login_required
def redo_history_custom_paper(paper_id):
    """
    Reopens a saved custom (MCQ/short/long academic exam) paper for another
    attempt -- see custom_paper_redo.html. Unavailable (404, flash +
    redirect) for a paper saved before the questions_json/solutions_json
    migration, same as a paper that doesn't exist: there's no structured
    data to rebuild a redo page from, only the PDF.
    """
    user = auth.current_user()
    record = history.get_custom_paper(paper_id, user["id"])
    if record is None:
        flash("That custom paper can't be redone (it may have been saved before this feature was added).", "error")
        return redirect(url_for("history_custom_papers"))
    items = _custom_paper_answerable_items(record["paper"])
    return render_template(
        "custom_paper_redo.html",
        active_step="paper",
        paper_id=paper_id,
        items=items,
    )


@app.route("/history/custom-papers/<int:paper_id>/grade-mcq", methods=["POST"])
@auth.login_required
def grade_custom_paper_mcq(paper_id):
    """
    Instant, free grading for a redone custom paper's MCQ question -- the
    correct option is already known (it came with the paper when it was
    generated), so this is a plain comparison, no AI call and no usage-
    budget cost, unlike grade_custom_paper_answer below.
    """
    user = auth.current_user()
    record = history.get_custom_paper(paper_id, user["id"])
    if record is None:
        return {"error": "That custom paper couldn't be found."}, 404

    data = request.get_json(silent=True) or {}
    item_id = data.get("item_id")
    selected_option = (data.get("selected_option") or "").strip().upper()
    if not item_id:
        return {"error": "Missing item_id."}, 400
    if not selected_option:
        return {"error": "Pick an option before submitting."}, 400

    _, question, solution = _find_custom_question_and_solution(record["paper"], record["solutions"], item_id)
    if question is None or question.get("type") != "mcq":
        return {"error": "That question isn't part of this paper."}, 404

    # _resolve_mcq_answer handles a model occasionally putting the answer
    # into the generic "answer" field instead of "correct_option" --
    # same fallback the PDF's solution rendering relies on.
    correct_option, explanation = history._resolve_mcq_answer(solution)
    correct_option = correct_option.strip().upper()
    return {
        "correct": bool(correct_option) and selected_option == correct_option,
        "correct_option": correct_option,
        "explanation": explanation or "",
    }


@app.route("/history/custom-papers/<int:paper_id>/grade-answer", methods=["POST"])
@auth.login_required
def grade_custom_paper_answer(paper_id):
    """
    AI-grades a redone custom paper's short/long answer against the
    already-known model answer -- see grade_custom_answer() in
    solvestreak.py for why judging against a known answer (rather than
    re-deriving one from scratch, like /paper/grade-attempt does for
    coding problems) is both cheaper and more accurate here. Same
    deliberately-ephemeral, same-shared-daily-quota pattern as
    /paper/grade-attempt -- costs one AI generation per submission.
    """
    user = auth.current_user()
    record = history.get_custom_paper(paper_id, user["id"])
    if record is None:
        return {"error": "That custom paper couldn't be found."}, 404

    data = request.get_json(silent=True) or {}
    item_id = data.get("item_id")
    answer = (data.get("answer") or "").strip()
    if not item_id:
        return {"error": "Missing item_id."}, 400
    if not answer:
        return {"error": "Write something before submitting."}, 400

    question_text, question, solution = _find_custom_question_and_solution(record["paper"], record["solutions"], item_id)
    if question is None or question.get("type") == "mcq":
        return {"error": "That question isn't part of this paper."}, 404

    model_answer = solution.get("answer") or ""

    try:
        _check_usage_budget(user)
        result = ss.grade_custom_answer(question_text, model_answer, answer)
        usage.record_usage(user["id"], 1)
    except ss.QuotaExceededError as e:
        return {"error": str(e)}, 429
    except ss.ModelOverloadedError as e:
        return {"error": str(e)}, 503
    except ss.NetworkError as e:
        return {"error": str(e)}, 503
    except Exception as e:
        _log_unexpected_error("grade_custom_answer", e)
        return {"error": "Couldn't grade that right now. Please try again."}, 500

    return result


@app.route("/history/<int:run_id>/pdf")
@auth.login_required
def history_pdf(run_id):
    user = auth.current_user()
    run_data = history.get_run(run_id, user["id"])
    if run_data is None:
        return "Session not found.", 404
    pdf_bytes = history.build_pdf(run_data)
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"solvestreak_run_{run_id}.pdf",
    )


@app.route("/history/custom-notes")
@auth.login_required
def history_custom_notes():
    user = auth.current_user()
    return render_template(
        "history_custom_notes.html",
        active_step="history",
        folders=history.get_note_folders(user["id"]),
        uncategorized_count=history.count_uncategorized_notes(user["id"]),
    )


@app.route("/history/custom-notes/folders", methods=["POST"])
@auth.login_required
def create_note_folder():
    user = auth.current_user()
    name = (request.form.get("name") or "").strip()
    if name:
        history.create_note_folder(user["id"], name)
    else:
        flash("Enter a folder name.", "error")
    return redirect(url_for("history_custom_notes"))


@app.route("/history/custom-notes/folders/<int:folder_id>/rename", methods=["POST"])
@auth.login_required
def rename_note_folder(folder_id):
    user = auth.current_user()
    new_name = (request.form.get("name") or "").strip()
    if new_name:
        changed = history.rename_note_folder(folder_id, user["id"], new_name)
        if not changed:
            flash("Couldn't rename that folder.", "error")
    else:
        flash("Enter a folder name.", "error")
    return redirect(url_for("history_custom_notes"))


@app.route("/history/custom-notes/folder/<int:folder_id>")
@auth.login_required
def history_custom_notes_folder(folder_id):
    user = auth.current_user()
    folder = history.get_note_folder(folder_id, user["id"])
    if folder is None:
        return "Folder not found.", 404
    notes_list = history.get_custom_notes_in_folder(user["id"], folder_id)
    return render_template(
        "history_custom_notes_folder.html",
        active_step="history",
        folder=folder,
        notes_list=notes_list,
    )


@app.route("/history/custom-notes/uncategorized")
@auth.login_required
def history_custom_notes_uncategorized():
    user = auth.current_user()
    notes_list = history.get_custom_notes_in_folder(user["id"], None)
    return render_template(
        "history_custom_notes_folder.html",
        active_step="history",
        folder=None,
        notes_list=notes_list,
    )


@app.route("/history/custom-notes/pdf/<int:note_id>")
@auth.login_required
def history_custom_notes_pdf(note_id):
    user = auth.current_user()
    pdf_bytes = history.get_custom_notes_pdf(note_id, user["id"])
    if pdf_bytes is None:
        return "Notes not found.", 404
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype="application/pdf",
        as_attachment=True,
        download_name=f"custom_notes_{note_id}.pdf",
    )


@app.route("/history/custom-notes/<int:note_id>/delete", methods=["POST"])
@auth.login_required
def delete_history_custom_note(note_id):
    user = auth.current_user()
    changed = history.delete_custom_note(note_id, user["id"])
    if not changed:
        flash("Couldn't find that set of notes.", "error")
    else:
        flash("Notes deleted.", "success")
    # Sent back to whichever folder/uncategorized page the delete button was
    # on, via a hidden "next" field in the form -- falls back to the folder
    # browser if that's somehow missing.
    next_url = request.form.get("next")
    if next_url and next_url.startswith("/history/custom-notes"):
        return redirect(next_url)
    return redirect(url_for("history_custom_notes"))


@app.route("/feedback", methods=["GET", "POST"])
@auth.login_required
def feedback_route():
    # Backs the feedback/suggestions popup in the topbar (see base.html) --
    # a fetch()-driven endpoint like /paper/custom/pdf, not a page render,
    # so it always returns JSON rather than redirecting or flashing.
    user = auth.current_user()

    if request.method == "GET":
        return {"items": feedback.list_feedback(user["id"])}

    data = request.get_json(silent=True) or {}
    message = (data.get("message") or "").strip()
    if not message:
        return {"error": "Write a note before sending."}, 400
    if len(message) > feedback.MAX_MESSAGE_LENGTH:
        return {"error": f"That's a bit long -- keep it under {feedback.MAX_MESSAGE_LENGTH} characters."}, 400

    feedback.save_feedback(user["id"], message)
    return {"ok": True}


@app.route("/feedback/flag", methods=["POST"])
@auth.login_required
def feedback_flag():
    # Backs the "Flag this question" modal (see base.html / solutions.html)
    # -- a separate endpoint from /feedback above because this one also
    # accepts an optional screenshot file, which needs multipart/form-data
    # rather than JSON. Saves into the same feedback.db (tagged with
    # `context`) so admins review everything from one place on /admin.
    user = auth.current_user()

    message = (request.form.get("message") or "").strip()
    context = (request.form.get("context") or "").strip() or None
    if not message:
        return {"error": "Describe what's wrong before sending."}, 400
    if len(message) > feedback.MAX_MESSAGE_LENGTH:
        return {"error": f"That's a bit long -- keep it under {feedback.MAX_MESSAGE_LENGTH} characters."}, 400

    screenshot_bytes = None
    screenshot_mimetype = None
    screenshot_file = request.files.get("screenshot")
    if screenshot_file and screenshot_file.filename:
        if screenshot_file.mimetype not in feedback.ALLOWED_SCREENSHOT_MIMETYPES:
            return {"error": "Screenshots must be PNG, JPEG, WEBP, or GIF."}, 400
        screenshot_bytes = screenshot_file.read()
        if len(screenshot_bytes) > feedback.MAX_SCREENSHOT_BYTES:
            return {"error": "That screenshot is over 5MB -- try a smaller image."}, 400
        screenshot_mimetype = screenshot_file.mimetype

    feedback.save_feedback(user["id"], message, context=context,
                            screenshot_bytes=screenshot_bytes, screenshot_mimetype=screenshot_mimetype)
    return {"ok": True}


@app.route("/admin/feedback/<int:feedback_id>/screenshot")
@auth.login_required
def admin_feedback_screenshot(feedback_id):
    # Admin-only, same "plain 404 instead of 403" reasoning as /admin
    # itself -- this never reveals whether a given feedback id even exists
    # to a non-admin.
    user = auth.current_user()
    if not auth.is_admin(user):
        return render_template(
            "error.html", title="Not found", message="That page doesn't exist.",
            back_href="/", back_label="Back to Dashboard",
        ), 404

    result = feedback.get_feedback_screenshot(feedback_id)
    if result is None:
        return render_template(
            "error.html", title="Not found", message="That screenshot doesn't exist.",
            back_href="/admin", back_label="Back to Admin Dashboard",
        ), 404

    screenshot_bytes, mimetype = result
    return send_file(io.BytesIO(screenshot_bytes), mimetype=mimetype)


# How recently someone must have been seen (see auth.touch_last_seen) to
# count as "active now" on the admin dashboard below. Matches the kind of
# window a person actually means by "active right now" -- long enough that
# someone reading a problem for a couple minutes still counts, short enough
# that someone who closed the tab an hour ago doesn't.
_ADMIN_ACTIVE_WINDOW = timedelta(minutes=5)


@app.route("/admin")
@auth.login_required
def admin_dashboard():
    # Gated behind is_admin, not a separate login system -- everyone signs
    # in the same way, this just decides what a particular signed-in person
    # is allowed to see. A plain 404 (rather than a 403 or a redirect) for
    # non-admins so the route's existence isn't revealed to anyone probing
    # for it; this never changes any other route's behavior for anyone.
    user = auth.current_user()
    if not auth.is_admin(user):
        return render_template(
            "error.html",
            title="Not found",
            message="That page doesn't exist.",
            back_href="/",
            back_label="Back to Dashboard",
        ), 404

    all_users = auth.get_all_users()
    now = datetime.now()

    def _is_active(u):
        if not u["last_seen_at"]:
            return False
        try:
            return now - datetime.fromisoformat(u["last_seen_at"]) < _ADMIN_ACTIVE_WINDOW
        except ValueError:
            return False

    users_display = [
        {**u, "is_active": _is_active(u), "today_generations": usage.get_user_count(u["id"])}
        for u in all_users
    ]
    active_now = sum(1 for u in users_display if u["is_active"])
    users_by_id = {u["id"]: u for u in all_users}

    feedback_items = []
    for item in feedback.list_all_feedback():
        sender = users_by_id.get(item["user_id"])
        feedback_items.append({
            **item,
            "user_name": (sender["name"] or sender["email"] or "Unknown") if sender else "Unknown",
            "user_email": sender["email"] if sender else None,
        })

    return render_template(
        "admin.html",
        active_step="admin",
        total_users=len(all_users),
        active_now=active_now,
        total_feedback=len(feedback_items),
        users=sorted(users_display, key=lambda u: u["created_at"] or "", reverse=True),
        feedback_items=feedback_items,
        today_global_calls=usage.get_global_count(),
        daily_global_call_budget=DAILY_GLOBAL_CALL_BUDGET,
        daily_generations_per_user=DAILY_GENERATIONS_PER_USER,
    )


@app.route("/settings/schedule", methods=["POST"])
@auth.login_required
def settings_schedule():
    # The one shared daily-run time applies app-wide, so only the admin
    # account can change it -- settings.html already hides this form from
    # everyone else, but that's just UI; this is the real guard, since
    # someone could otherwise POST here directly and change it for
    # everyone regardless of what the page shows them.
    if not auth.is_admin(auth.current_user()):
        flash("Only the admin account can change the daily automation time.", "error")
        return redirect(url_for("auth.settings"))

    daily_run_time = request.form.get("daily_run_time", "").strip()
    ok, message = scheduler.set_time(daily_run_time)
    flash(message, "success" if ok else "error")
    return redirect(url_for("auth.settings"))


if __name__ == "__main__":
    app.run(debug=True, use_reloader=False)
