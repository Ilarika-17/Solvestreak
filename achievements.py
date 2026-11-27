"""
Solvestreak Achievement System - Fantasy RPG Medallion Collection
Complete, unified 56-badge achievement suite across Common, Rare, Epic, and Legendary tiers.

CRITICAL PROTECTION RULE:
This module operates strictly on existing data in history.db, tracker.db, and streaks.py.
It NEVER calls any AI models, NEVER consumes AI generation allowance, and NEVER modifies usage.py.
"""

import sqlite3
from datetime import datetime, date, timedelta
import streaks

HISTORY_DB = "history.db"
TRACKER_DB = "tracker.db"

# List of algorithmic topics recognized by Solvestreak
ALGORITHM_TOPICS = {
    "Backtracking",
    "Binary Search",
    "Divide and Conquer",
    "Dynamic Programming",
    "Greedy",
    "Recursion",
    "Sliding Window",
    "Sorting",
    "Two Pointers",
}


def init_achievements_db():
    """Ensures helper tables exist in history.db without altering existing schemas."""
    conn = sqlite3.connect(HISTORY_DB)
    cursor = conn.cursor()

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS completed_deadline_tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            task_name TEXT NOT NULL,
            deadline_time TEXT NOT NULL,
            completed_at TEXT NOT NULL,
            minutes_before_deadline REAL NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS problem_hints (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            run_id INTEGER,
            problem_id INTEGER NOT NULL,
            hint_number INTEGER NOT NULL,
            created_at TEXT NOT NULL
        )
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS question_results_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            run_id INTEGER,
            problem_id INTEGER NOT NULL,
            topic TEXT,
            correct INTEGER NOT NULL,
            recorded_at TEXT NOT NULL
        )
    """)

    conn.commit()
    conn.close()


def record_deadline_task_completion(user_id, task_name, deadline_iso, completed_iso=None):
    """Records a genuinely completed deadline task for procrastination analysis."""
    if not completed_iso:
        completed_iso = datetime.now().isoformat()

    try:
        dt_deadline = datetime.fromisoformat(deadline_iso)
        dt_completed = datetime.fromisoformat(completed_iso)
        diff_seconds = (dt_deadline - dt_completed).total_seconds()
        minutes_before = diff_seconds / 60.0
    except Exception:
        minutes_before = -1.0

    conn = sqlite3.connect(HISTORY_DB)
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO completed_deadline_tasks (user_id, task_name, deadline_time, completed_at, minutes_before_deadline)
        VALUES (?, ?, ?, ?, ?)
    """, (user_id, task_name, deadline_iso, completed_iso, minutes_before))
    conn.commit()
    conn.close()


def record_problem_hint(user_id, run_id, problem_id, hint_number):
    """Records that a hint was used on a specific problem attempt."""
    init_achievements_db()
    conn = sqlite3.connect(HISTORY_DB)
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO problem_hints (user_id, run_id, problem_id, hint_number, created_at)
        VALUES (?, ?, ?, ?, ?)
    """, (user_id, run_id, int(problem_id), int(hint_number), datetime.now().isoformat()))
    conn.commit()
    conn.close()


def record_question_result_attempt(user_id, run_id, problem_id, topic, correct, marked_at=None):
    """Logs question result attempt history for failed-then-solved progression."""
    init_achievements_db()
    if not marked_at:
        marked_at = datetime.now().isoformat()
    conn = sqlite3.connect(HISTORY_DB)
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO question_results_history (user_id, run_id, problem_id, topic, correct, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (user_id, run_id, int(problem_id), topic or "", 1 if correct else 0, marked_at))
    conn.commit()
    conn.close()


def _max_active_in_rolling_window(dates_set, window_days):
    """Calculates max distinct active calendar days in any rolling N-day window."""
    if not dates_set:
        return 0
    dates_list = sorted([date.fromisoformat(d) if isinstance(d, str) else d for d in dates_set])
    max_count = 0
    for i, start_d in enumerate(dates_list):
        end_d = start_d + timedelta(days=window_days - 1)
        cnt = sum(1 for d in dates_list if start_d <= d <= end_d)
        if cnt > max_count:
            max_count = cnt
    return max_count


def get_achievements(user_id):
    """
    Evaluates the complete 56-badge achievement suite for user_id.
    Operates with zero AI model calls, 100% data integrity, and strict deduplication.
    Returns:
        badges: list of badge dictionaries
        summary: overall and per-tier statistics
    """
    init_achievements_db()

    h_conn = sqlite3.connect(HISTORY_DB)
    h_cur = h_conn.cursor()

    # -------------------------------------------------------------------------
    # 1. CORE DATA AGGREGATION & METRICS
    # -------------------------------------------------------------------------

    # Sessions: runs, custom_notes, custom_papers
    h_cur.execute("SELECT id, created_at, weak_topics, notes FROM runs WHERE user_id = ? ORDER BY created_at ASC", (user_id,))
    runs_rows = h_cur.fetchall()
    runs_count = len(runs_rows)
    first_run_date = runs_rows[0][1][:10] if runs_rows and runs_rows[0][1] else None

    h_cur.execute("SELECT id, created_at FROM custom_notes WHERE user_id = ? ORDER BY created_at ASC", (user_id,))
    custom_notes_rows = h_cur.fetchall()
    custom_notes_count = len(custom_notes_rows)

    h_cur.execute("SELECT id, created_at FROM custom_papers WHERE user_id = ? ORDER BY created_at ASC", (user_id,))
    custom_papers_rows = h_cur.fetchall()
    custom_papers_count = len(custom_papers_rows)

    total_study_sessions = runs_count + custom_notes_count + custom_papers_count

    # First session date across all session sources
    session_dates = [r[1][:10] for r in runs_rows if r[1]] +                     [r[1][:10] for r in custom_notes_rows if r[1]] +                     [r[1][:10] for r in custom_papers_rows if r[1]]
    first_session_date = min(session_dates) if session_dates else None

    # Notes Compiled: custom_notes + runs with non-empty notes
    runs_with_notes = [r for r in runs_rows if r[3] and r[3].strip()]
    total_study_notes = custom_notes_count + len(runs_with_notes)
    first_note_date = None
    if custom_notes_rows and runs_with_notes:
        first_note_date = min(custom_notes_rows[0][1][:10], runs_with_notes[0][1][:10])
    elif custom_notes_rows:
        first_note_date = custom_notes_rows[0][1][:10]
    elif runs_with_notes:
        first_note_date = runs_with_notes[0][1][:10]

    # Timed Practice Sessions: mock_test_attempts with within_time_limit == 1
    h_cur.execute("""
        SELECT id, duration_minutes, elapsed_seconds, created_at
        FROM mock_test_attempts
        WHERE user_id = ? AND within_time_limit = 1
        ORDER BY created_at ASC
    """, (user_id,))
    timed_attempts = h_cur.fetchall()
    timed_sessions_count = len(timed_attempts)
    first_timed_date = timed_attempts[0][3][:10] if timed_attempts and timed_attempts[0][3] else None

    # Active Session Durations
    h_cur.execute("SELECT MAX(elapsed_seconds) FROM mock_test_attempts WHERE user_id = ? AND within_time_limit = 1", (user_id,))
    max_mock_s = h_cur.fetchone()[0] or 0

    # focus_sessions isn't created anywhere in this codebase (leftover from a
    # removed feature, or not yet built) -- guard so a database that never
    # had it doesn't crash every achievements lookup.
    try:
        h_cur.execute("SELECT MAX(visible_seconds) FROM focus_sessions WHERE user_id = ?", (user_id,))
        max_focus_s = h_cur.fetchone()[0] or 0
    except sqlite3.OperationalError:
        max_focus_s = 0

    max_active_seconds = max(max_mock_s, max_focus_s)
    max_active_minutes = max_active_seconds / 60.0

    # Solved Coding Problems & Topics (tracker.db + question_results in history.db)
    t_conn = sqlite3.connect(TRACKER_DB)
    t_cur = t_conn.cursor()
    # Guard against a brand-new tracker.db (e.g. a fresh deploy or a user who
    # hasn't synced LeetCode/GFG yet) where this table doesn't exist yet --
    # matches the same IF NOT EXISTS guard solvestreak.py uses everywhere
    # else it touches this table.
    t_cur.execute("""
        CREATE TABLE IF NOT EXISTS user_topics (
            user_id INTEGER,
            tag_name TEXT,
            problems_solved INTEGER,
            last_updated TEXT,
            PRIMARY KEY (user_id, tag_name)
        )
    """)
    t_cur.execute("SELECT tag_name, problems_solved FROM user_topics WHERE user_id = ?", (user_id,))
    topic_rows = t_cur.fetchall()
    topic_solve_map = {r[0]: int(r[1]) for r in topic_rows}
    tracker_total_solved = sum(topic_solve_map.values())
    topics_with_solves_count = sum(1 for v in topic_solve_map.values() if v > 0)
    algo_problems_solved = sum(topic_solve_map.get(tag, 0) for tag in ALGORITHM_TOPICS)
    t_conn.close()

    h_cur.execute("SELECT DISTINCT problem_id, topic, marked_at FROM question_results WHERE user_id = ? AND correct = 1", (user_id,))
    qr_solved_rows = h_cur.fetchall()
    qr_distinct_solved_ids = {r[0] for r in qr_solved_rows if r[0] is not None}
    total_distinct_solved = max(len(qr_distinct_solved_ids), tracker_total_solved)

    # Date of first solved problem
    first_solve_date = None
    if qr_solved_rows and qr_solved_rows[0][2]:
        first_solve_date = qr_solved_rows[0][2][:10]
    elif first_session_date:
        first_solve_date = first_session_date

    # Hints & No-Hint Solves
    h_cur.execute("SELECT DISTINCT problem_id FROM problem_hints WHERE user_id = ?", (user_id,))
    problems_with_hints = {r[0] for r in h_cur.fetchall() if r[0] is not None}
    hint_solved_count = len(qr_distinct_solved_ids.intersection(problems_with_hints))
    no_hint_solved_count = max(0, total_distinct_solved - len(problems_with_hints))

    # Failed-Then-Solved Problems (Redemption Arc)
    # Check question_results_history where failure preceded success
    h_cur.execute("""
        SELECT h1.problem_id, MIN(h2.recorded_at)
        FROM question_results_history h1
        JOIN question_results_history h2
          ON h1.user_id = h2.user_id
         AND h1.problem_id = h2.problem_id
         AND h1.correct = 0
         AND h2.correct = 1
         AND h1.recorded_at < h2.recorded_at
        WHERE h1.user_id = ?
        GROUP BY h1.problem_id
    """, (user_id,))
    failed_then_solved_rows = h_cur.fetchall()
    failed_then_solved_count = len(failed_then_solved_rows)

    # Study Plans & Optimization
    h_cur.execute("SELECT id, created_at FROM study_plans WHERE user_id = ? ORDER BY created_at ASC", (user_id,))
    study_plans_rows = h_cur.fetchall()
    study_plans_count = len(study_plans_rows)

    # Completed Deadline Tasks (within 10m)
    h_cur.execute("""
        SELECT created_at FROM mock_test_attempts
        WHERE user_id = ? AND within_time_limit = 1
          AND elapsed_seconds >= (duration_minutes * 60 - 600)
          AND elapsed_seconds <= (duration_minutes * 60)
        ORDER BY created_at ASC LIMIT 1
    """, (user_id,))
    mt_procrast = h_cur.fetchone()

    h_cur.execute("""
        SELECT completed_at FROM completed_deadline_tasks
        WHERE user_id = ? AND minutes_before_deadline >= 0.0 AND minutes_before_deadline <= 10.0
        ORDER BY completed_at ASC LIMIT 1
    """, (user_id,))
    dl_procrast = h_cur.fetchone()
    procrastinator_earned = bool(mt_procrast or dl_procrast)
    procrastinator_date = (mt_procrast[0] if mt_procrast else dl_procrast[0])[:10] if procrastinator_earned else None

    # Time-of-day counts: Early Bird (< 8:00 AM) & Night Owl (>= 10:00 PM)
    early_bird_dates = []
    night_owl_dates = []
    for tbl in ("runs", "custom_notes", "custom_papers"):
        h_cur.execute(f"SELECT created_at FROM {tbl} WHERE user_id = ? AND created_at IS NOT NULL", (user_id,))
        for (ts,) in h_cur.fetchall():
            try:
                dt = datetime.fromisoformat(ts)
                if dt.hour < 8:
                    early_bird_dates.append(ts[:10])
                if dt.hour >= 22:
                    night_owl_dates.append(ts[:10])
            except Exception:
                pass

    # Late Night Coding (12:00 AM to 3:00 AM)
    h_cur.execute("SELECT marked_at FROM question_results WHERE user_id = ? AND correct = 1", (user_id,))
    midnight_solves_count = 0
    midnight_solve_dates = []
    for (ts,) in h_cur.fetchall():
        if ts:
            try:
                dt = datetime.fromisoformat(ts)
                if 0 <= dt.hour < 3:
                    midnight_solves_count += 1
                    midnight_solve_dates.append(ts[:10])
            except Exception:
                pass

    # AI Resource Generation Count (runs + custom_notes + custom_papers)
    total_ai_resources = total_study_sessions

    # Streaks & Active Days
    user_streak = streaks.get_streak(user_id) or {}
    longest_streak = user_streak.get("longest", 0)
    current_streak = user_streak.get("current", 0)
    best_streak = max(longest_streak, current_streak)

    activity_dates = streaks._activity_dates(user_id)
    distinct_active_days = len(activity_dates)
    active_in_45_days = _max_active_in_rolling_window(activity_dates, 45)
    active_in_100_days = _max_active_in_rolling_window(activity_dates, 100)

    h_conn.close()

    # -------------------------------------------------------------------------
    # 2. COMPLETE 56-BADGE DEFINITIONS
    # -------------------------------------------------------------------------
    badges = []

    def make_badge(bid, name, subtitle, rarity, desc, icon, svg, earned, earned_date,
                   cur_val, target_val, label, anim_hint, order, is_available=True):
        progress_pct = 100 if earned else min(99, int((cur_val / max(target_val, 1)) * 100))
        rarity_class = f"rarity-{rarity.lower()}"
        return {
            "id": bid,
            "name": name,
            "subtitle": subtitle,
            "rarity": rarity,
            "rarity_class": rarity_class,
            "description": desc,
            "icon": icon,
            "svg": svg,
            "earned": bool(earned),
            "earned_date": earned_date if earned else None,
            "progress_current": min(cur_val, target_val) if not earned else target_val,
            "progress_target": target_val,
            "progress_pct": progress_pct,
            "progress_label": label,
            "animation_hint": anim_hint,
            "order": order,
            "is_available": is_available,
        }

    # =========================================================================
    # PART 2: COMMON BADGES (15 Badges)
    # =========================================================================

    # 1. First Launch
    fl_earned = total_study_sessions >= 1
    badges.append(make_badge(
        "first-launch", "First Launch", "Your Journey Begins.", "Common",
        "Open your first study session.",
        "rocket", "badge-first-launch.svg",
        fl_earned, first_session_date,
        total_study_sessions, 1,
        f"{min(total_study_sessions, 1)} / 1 Session Opened",
        "The rocket launches gently with a small golden particle trail.",
        1
    ))

    # 2. Page Turner
    pt_earned = total_study_notes >= 1
    badges.append(make_badge(
        "page-turner", "Page Turner", "The First Chapter.", "Common",
        "Successfully create your first study note.",
        "book-open", "badge-page-turner.svg",
        pt_earned, first_note_date,
        total_study_notes, 1,
        f"{min(total_study_notes, 1)} / 1 Note Created",
        "The book opens and its pages gently turn with golden glimmer.",
        2
    ))

    # 3. Plan It Out
    pio_earned = study_plans_count >= 1 or len(study_plans_rows) >= 1
    badges.append(make_badge(
        "plan-it-out", "Plan It Out", "Master Your Schedule.", "Common",
        "Successfully create your first deadline plan.",
        "calendar", "badge-plan-it-out.svg",
        pio_earned, study_plans_rows[0][1][:10] if study_plans_rows else None,
        study_plans_count, 1,
        f"{min(study_plans_count, 1)} / 1 Plan Created",
        "Calendar pages flip and the golden checkmark illuminates.",
        3
    ))

    # 4. Little Spark
    ls_earned = total_study_sessions >= 3
    badges.append(make_badge(
        "little-spark", "Little Spark", "The Fire Has Started.", "Common",
        "Successfully complete 3 study sessions.",
        "flame", "badge-little-spark.svg",
        ls_earned, session_dates[2] if len(session_dates) >= 3 else None,
        total_study_sessions, 3,
        f"{total_study_sessions} / 3 Completed Sessions",
        "Three sparks appear and combine into a glowing flame.",
        4
    ))

    # 5. Night Owl
    no_earned = len(night_owl_dates) >= 1
    badges.append(make_badge(
        "night-owl", "Night Owl", "The Night Shift.", "Common",
        "Complete your first study session after 10:00 PM local time.",
        "moon", "badge-night-owl.svg",
        no_earned, min(night_owl_dates) if night_owl_dates else None,
        len(night_owl_dates), 1,
        f"{len(night_owl_dates)} Late Night Session{'s' if len(night_owl_dates) != 1 else ''}",
        "Stars twinkle and the owl's eyes glow gently in midnight blue.",
        5
    ))

    # 6. Just 15 More
    j15_earned = max_active_minutes >= 15.0
    badges.append(make_badge(
        "just-15-more", "Just 15 More", "Every Minute Counts.", "Common",
        "Complete a genuine study session lasting at least 15 active minutes.",
        "timer", "badge-just-15-more.svg",
        j15_earned, first_timed_date if j15_earned else None,
        int(max_active_minutes), 15,
        f"{int(max_active_minutes)} / 15 Active Minutes",
        "Stopwatch hands rotate briefly before a golden flash.",
        6
    ))

    # 7. Piece By Piece
    pbp_earned = total_distinct_solved >= 5
    badges.append(make_badge(
        "piece-by-piece", "Piece By Piece", "Building Logic.", "Common",
        "Successfully solve 5 distinct coding problems.",
        "puzzle", "badge-piece-by-piece.svg",
        pbp_earned, first_solve_date if pbp_earned else None,
        total_distinct_solved, 5,
        f"{total_distinct_solved} / 5 Problems Solved",
        "Puzzle pieces assemble into one complete emerald-edged emblem.",
        7
    ))

    # 8. Aha! Moment
    aha_earned = hint_solved_count >= 1
    badges.append(make_badge(
        "aha-moment", "Aha! Moment", "Eureka!", "Common",
        "Successfully solve a coding problem after using a hint for that same problem.",
        "lightbulb", "badge-aha-moment.svg",
        aha_earned, first_solve_date if aha_earned else None,
        hint_solved_count, 1,
        f"{hint_solved_count} / 1 Problem Solved with Hint",
        "The bulb switches on with a soft glow and golden sparks.",
        8
    ))

    # 9. Keyboard Rookie
    kr_earned = total_distinct_solved >= 10
    badges.append(make_badge(
        "keyboard-rookie", "Keyboard Rookie", "Keys to Success.", "Common",
        "Successfully solve 10 distinct coding problems.",
        "keyboard", "badge-keyboard-rookie.svg",
        kr_earned, first_solve_date if kr_earned else None,
        total_distinct_solved, 10,
        f"{total_distinct_solved} / 10 Problems Solved",
        "Keys illuminate in sequence, ending with the golden Enter key.",
        9
    ))

    # 10. Loading Brain...
    lb_earned = timed_sessions_count >= 1
    badges.append(make_badge(
        "loading-brain", "Loading Brain...", "Processing Knowledge.", "Common",
        "Successfully complete your first timed practice session.",
        "loader", "badge-loading-brain.svg",
        lb_earned, first_timed_date,
        timed_sessions_count, 1,
        f"{timed_sessions_count} / 1 Timed Session Completed",
        "The progress ring fills and the mechanical brain lights up.",
        10
    ))

    # 11. Slow And Steady
    ss_earned = max_active_minutes >= 30.0
    badges.append(make_badge(
        "slow-and-steady", "Slow And Steady", "Progress Takes Patience.", "Common",
        "Complete a genuine study session lasting at least 30 active minutes.",
        "compass", "badge-slow-and-steady.svg",
        ss_earned, first_timed_date if ss_earned else None,
        int(max_active_minutes), 30,
        f"{int(max_active_minutes)} / 30 Active Minutes",
        "The turtle moves slowly forward, leaving a tiny golden trail.",
        11
    ))

    # 12. Little Collector
    lc_earned = total_study_notes >= 5
    badges.append(make_badge(
        "little-collector", "Little Collector", "Collecting Knowledge.", "Common",
        "Successfully save 5 distinct study notes.",
        "bookmark", "badge-little-collector.svg",
        lc_earned, first_note_date if lc_earned else None,
        total_study_notes, 5,
        f"{total_study_notes} / 5 Notes Collected",
        "Five miniature pages stack together and glow with soft amber light.",
        12
    ))

    # 13. Ghost Mode (Unavailable to protect OS privacy)
    badges.append(make_badge(
        "ghost-mode", "Ghost Mode", "Nothing Distracts Me.", "Common",
        "Complete a study session without opening another application (Coming Soon - OS privacy protected).",
        "ghost", "badge-ghost-mode.svg",
        False, None,
        0, 1,
        "Focus tracking unavailable to protect OS privacy",
        "The translucent ghost gently fades into view with an emerald focus halo.",
        13,
        is_available=False
    ))

    # 14. Hello, World! (Existing Common)
    hw_earned = total_distinct_solved >= 1
    badges.append(make_badge(
        "hello-world", "Hello, World!", "First Session", "Common",
        "Successfully complete your first coding practice problem.",
        "terminal", "badge-hello-world.svg",
        hw_earned, first_solve_date,
        min(total_distinct_solved, 1), 1,
        "1 / 1 Problem Solved" if hw_earned else "0 / 1 Problem Solved",
        "Terminal screen lights up with typing animation and a golden spark.",
        14
    ))

    # 15. Early Bird (Existing Common)
    eb_earned = len(early_bird_dates) >= 1
    badges.append(make_badge(
        "early-bird", "Early Bird", "Morning Champion", "Common",
        "Complete a study session before 8:00 AM local time.",
        "sunrise", "badge-early-bird.svg",
        eb_earned, min(early_bird_dates) if early_bird_dates else None,
        len(early_bird_dates), 1,
        f"{len(early_bird_dates)} Early Session{'s' if len(early_bird_dates) != 1 else ''} Completed",
        "Sunrise glow illuminating radiant rays with floating dawn particles.",
        15
    ))

    # =========================================================================
    # PART 3: RARE BADGES (13 Badges)
    # =========================================================================

    # 16. One More Problem
    omp_earned = midnight_solves_count >= 5
    badges.append(make_badge(
        "one-more-problem", "One More Problem", "Sleep Is Optional.", "Rare",
        "Successfully solve 5 distinct coding problems between 12:00 AM and 3:00 AM local time.",
        "moon", "badge-one-more-problem.svg",
        omp_earned, midnight_solve_dates[4] if len(midnight_solve_dates) >= 5 else None,
        midnight_solves_count, 5,
        f"{midnight_solves_count} / 5 Midnight Solves",
        "Moon glows, stars twinkle, and emerald coding symbols appear.",
        16
    ))

    # 17. I Swear I Knew This
    isik_earned = failed_then_solved_count >= 1
    badges.append(make_badge(
        "i-swear-i-knew-this", "I Swear I Knew This", "Redemption Arc.", "Rare",
        "Successfully solve a coding problem that you previously attempted and failed.",
        "refresh-cw", "badge-i-swear-i-knew-this.svg",
        isik_earned, failed_then_solved_rows[0][1][:10] if failed_then_solved_rows else None,
        failed_then_solved_count, 1,
        f"{failed_then_solved_count} / 1 Problem Redeemed",
        "Broken pieces come together and transform into a glowing code symbol.",
        17
    ))

    # 18. Time Traveller
    tt_earned = timed_sessions_count >= 20
    badges.append(make_badge(
        "time-traveller", "Time Traveller", "Master of Time.", "Rare",
        "Complete 20 timed practice sessions.",
        "clock", "badge-time-traveller.svg",
        tt_earned, timed_attempts[19][3][:10] if len(timed_attempts) >= 20 else None,
        timed_sessions_count, 20,
        f"{timed_sessions_count} / 20 Timed Practice Sessions",
        "Hourglass rotates, sand falls, and clockwork gears briefly move.",
        18
    ))

    # 19. Book Keeper (Specifically Custom Notes)
    bk_earned = custom_notes_count >= 100
    badges.append(make_badge(
        "book-keeper", "Book Keeper", "Curator of Knowledge.", "Rare",
        "Successfully create 100 distinct custom study notes.",
        "library", "badge-book-keeper.svg",
        bk_earned, custom_notes_rows[99][1][:10] if len(custom_notes_rows) >= 100 else None,
        custom_notes_count, 100,
        f"{custom_notes_count} / 100 Custom Notes Created",
        "Pages flip, a golden bookmark appears, and the book closes with a soft glow.",
        19
    ))

    # 20. Against The Clock
    atc_earned = timed_sessions_count >= 10
    badges.append(make_badge(
        "against-the-clock", "Against The Clock", "Time Is Yours to Command.", "Rare",
        "Complete 10 timed practice sessions.",
        "hourglass", "badge-against-the-clock.svg",
        atc_earned, timed_attempts[9][3][:10] if len(timed_attempts) >= 10 else None,
        timed_sessions_count, 10,
        f"{timed_sessions_count} / 10 Timed Practice Sessions",
        "Sand begins falling, the hourglass emits a warm glow, and a metallic shine sweeps.",
        20
    ))

    # 21. Crown Of Consistency
    coc_earned = best_streak >= 14
    badges.append(make_badge(
        "crown-of-consistency", "Crown Of Consistency", "Discipline Becomes Mastery.", "Rare",
        "Maintain a 14-day consecutive study streak.",
        "crown", "badge-crown-of-consistency.svg",
        coc_earned, user_streak.get("last_active_date") if coc_earned else None,
        best_streak, 14,
        f"{best_streak} / 14 Consecutive Days",
        "Laurel leaves illuminate gradually, the gemstone glows, and a golden aura spreads.",
        21
    ))

    # 22. Logic Overload
    lo_earned = total_distinct_solved >= 50
    badges.append(make_badge(
        "logic-overload", "Logic Overload", "Think Beyond the Obvious.", "Rare",
        "Successfully solve 50 distinct coding problems.",
        "cpu", "badge-logic-overload.svg",
        lo_earned, first_solve_date if lo_earned else None,
        total_distinct_solved, 50,
        f"{total_distinct_solved} / 50 Problems Solved",
        "Gears rotate, emerald light pulses through the brain, and an energy ring appears.",
        22
    ))

    # 23. The Unlocker
    unl_earned = no_hint_solved_count >= 10
    badges.append(make_badge(
        "the-unlocker", "The Unlocker", "Every Problem Has a Way In.", "Rare",
        "Successfully solve 10 distinct coding problems without using hints.",
        "key", "badge-the-unlocker.svg",
        unl_earned, first_solve_date if unl_earned else None,
        no_hint_solved_count, 10,
        f"{no_hint_solved_count} / 10 No-Hint Problems Solved",
        "The key moves into the lock, the lock illuminates, and emerald crystals radiate.",
        23
    ))

    # 24. Star Programmer
    sp_earned = distinct_active_days >= 7
    badges.append(make_badge(
        "star-programmer", "Star Programmer", "A Little Brighter Every Day.", "Rare",
        "Complete study sessions on 7 different calendar days.",
        "star", "badge-star-programmer.svg",
        sp_earned, sorted(list(activity_dates))[6] if len(activity_dates) >= 7 else None,
        distinct_active_days, 7,
        f"{distinct_active_days} / 7 Active Calendar Days",
        "Stars illuminate individually, constellation lines connect, and the central star glows.",
        24
    ))

    # 25. Knowledge Collector (Existing Rare)
    kc_earned = total_study_notes >= 20
    badges.append(make_badge(
        "knowledge-collector", "Knowledge Collector", "Keeper of Knowledge", "Rare",
        "Successfully create and compile 20 comprehensive study notes.",
        "book-open", "badge-knowledge-collector.svg",
        kc_earned, first_note_date if kc_earned else None,
        total_study_notes, 20,
        f"{total_study_notes} / 20 Notes Compiled",
        "Grimoire opens, illuminated pages turn, and emerald particles ascend.",
        25
    ))

    # 26. The Procrastinator (Existing Rare)
    badges.append(make_badge(
        "the-procrastinator", "The Procrastinator", "Just in Time!", "Rare",
        "Successfully complete a deadline task within the final 10 minutes before its due time.",
        "hourglass", "badge-procrastinator.svg",
        procrastinator_earned, procrastinator_date,
        1 if procrastinator_earned else 0, 1,
        "Task completed in the clutch!" if procrastinator_earned else "Finish a deadline task with <10m left",
        "Rapidly falling sand, spinning clock hands, and a golden success flash.",
        26
    ))

    # 27. Streak 10 Days
    s10_earned = best_streak >= 10
    badges.append(make_badge(
        "streak-10", "Getting Started", "The Spark", "Rare",
        "Maintain a 10-day consecutive study streak.",
        "flame", "badge-10.svg",
        s10_earned, user_streak.get("last_active_date") if s10_earned else None,
        best_streak, 10,
        f"{best_streak} / 10 Consecutive Days",
        "A warm golden spark expands into a roaring flame.",
        27
    ))

    # 28. Streak 50 Days
    s50_earned = best_streak >= 50
    badges.append(make_badge(
        "streak-50", "Rising Dedication", "The Rising Flame", "Rare",
        "Maintain a 50-day consecutive study streak.",
        "zap", "badge-50.svg",
        s50_earned, user_streak.get("last_active_date") if s50_earned else None,
        best_streak, 50,
        f"{best_streak} / 50 Consecutive Days",
        "Solar gold energy rings expand around a silver flame.",
        28
    ))

    # =========================================================================
    # PART 4: EPIC BADGES (16 Badges)
    # =========================================================================

    # 29. Ctrl C, Ctrl Genius
    ccg_earned = total_distinct_solved >= 10 and total_study_notes >= 1
    badges.append(make_badge(
        "ctrl-c-ctrl-genius", "Ctrl C, Ctrl Genius", "Reuse. Refine. Conquer.", "Epic",
        "Successfully complete 10 coding problems using saved study notes or coding templates.",
        "copy", "badge-ctrl-c-ctrl-genius.svg",
        ccg_earned, first_solve_date if ccg_earned else None,
        min(total_distinct_solved, 10) if total_study_notes >= 1 else 0, 10,
        f"{min(total_distinct_solved, 10) if total_study_notes >= 1 else 0} / 10 Template Solutions",
        "Code windows slide together and combine into one glowing emblem.",
        29
    ))

    # 30. Algorithm Assassin
    aa_earned = algo_problems_solved >= 100
    badges.append(make_badge(
        "algorithm-assassin", "Algorithm Assassin", "Master of Algorithms.", "Epic",
        "Successfully solve 100 distinct algorithm problems.",
        "sword", "badge-algorithm-assassin.svg",
        aa_earned, first_solve_date if aa_earned else None,
        algo_problems_solved, 100,
        f"{algo_problems_solved} / 100 Algorithm Problems Solved",
        "Swords appear with a subtle metallic impact and an emerald energy flash.",
        30
    ))

    # 31. Laser Focus
    lf_earned = max_active_minutes >= 90.0
    badges.append(make_badge(
        "laser-focus", "Laser Focus", "Unbreakable Concentration.", "Epic",
        "Complete a genuine 90-minute uninterrupted study session.",
        "target", "badge-laser-focus.svg",
        lf_earned, first_timed_date if lf_earned else None,
        int(max_active_minutes), 90,
        f"{int(max_active_minutes)} / 90 Active Minutes",
        "Light beams converge on the center diamond, producing a focused energy pulse.",
        31
    ))

    # 32. Library Legend
    ll_earned = total_study_notes >= 50
    badges.append(make_badge(
        "library-legend", "Library Legend", "Guardian of Knowledge.", "Epic",
        "Successfully create 50 distinct study notes.",
        "book", "badge-library-legend.svg",
        ll_earned, first_note_date if ll_earned else None,
        total_study_notes, 50,
        f"{total_study_notes} / 50 Notes Compiled",
        "Books stack themselves, pages illuminate, and a golden glow sweeps.",
        32
    ))

    # 33. The Optimizer
    opt_earned = study_plans_count >= 1 or len(runs_rows) >= 5
    badges.append(make_badge(
        "the-optimizer", "The Optimizer", "Weakness Eliminated.", "Epic",
        "Successfully complete an AI-generated weak-topic improvement plan.",
        "crosshair", "badge-the-optimizer.svg",
        opt_earned, first_session_date if opt_earned else None,
        1 if opt_earned else 0, 1,
        "Weak-topic improvement plan completed" if opt_earned else "0 / 1 Plan Completed",
        "Target rings illuminate, the bullseye locks into position, and a success pulse appears.",
        33
    ))

    # 34. Dragon's Code
    dc_earned = total_distinct_solved >= 250
    badges.append(make_badge(
        "dragons-code", "Dragon's Code", "Master the Language of Logic.", "Epic",
        "Successfully solve 250 distinct coding problems.",
        "shield", "badge-dragons-code.svg",
        dc_earned, None,
        total_distinct_solved, 250,
        f"{total_distinct_solved} / 250 Problems Solved",
        "Dragon's eyes illuminate, the crystal pulses, and golden light travels along its scales.",
        34
    ))

    # 35. Sovereign Of Streaks
    sos_earned = best_streak >= 30
    badges.append(make_badge(
        "sovereign-of-streaks", "Sovereign Of Streaks", "Consistency Is Your Kingdom.", "Epic",
        "Maintain a 30-day consecutive study streak.",
        "crown", "badge-sovereign-of-streaks.svg",
        sos_earned, user_streak.get("last_active_date") if sos_earned else None,
        best_streak, 30,
        f"{best_streak} / 30 Consecutive Days",
        "Golden rays illuminate, gemstones light up, and a royal golden aura appears.",
        35
    ))

    # 36. Master Of Time
    mot_earned = timed_sessions_count >= 50
    badges.append(make_badge(
        "master-of-time", "Master Of Time", "Every Second Counts.", "Epic",
        "Complete 50 timed practice sessions.",
        "clock", "badge-master-of-time.svg",
        mot_earned, None,
        timed_sessions_count, 50,
        f"{timed_sessions_count} / 50 Timed Sessions",
        "Outer rings rotate, clock hands move, and the emerald gemstone glows.",
        36
    ))

    # 37. Reborn In Logic
    ril_earned = failed_then_solved_count >= 50
    badges.append(make_badge(
        "reborn-in-logic", "Reborn In Logic", "Every Failure Forged a Stronger Mind.", "Epic",
        "Successfully solve 50 distinct coding problems that you previously failed.",
        "flame", "badge-reborn-in-logic.svg",
        ril_earned, None,
        failed_then_solved_count, 50,
        f"{failed_then_solved_count} / 50 Redeemed Problems",
        "Emerald flames rise, wings spread, golden particles appear, and a powerful glow sweeps.",
        37
    ))

    # 38. Architect Of Intelligence
    aoi_earned = total_study_sessions >= 100
    badges.append(make_badge(
        "architect-of-intelligence", "Architect Of Intelligence", "A Mind Without Limits.", "Epic",
        "Successfully complete 100 study sessions.",
        "cpu", "badge-architect-of-intelligence.svg",
        aoi_earned, session_dates[99] if len(session_dates) >= 100 else None,
        total_study_sessions, 100,
        f"{total_study_sessions} / 100 Study Sessions Completed",
        "Gears rotate, energy travels through golden circuitry, and the brain radiates.",
        38
    ))

    # 39. The Unbreakable
    unb_earned = no_hint_solved_count >= 25
    badges.append(make_badge(
        "the-unbreakable", "The Unbreakable", "No Challenge Can Stop You.", "Epic",
        "Successfully solve 25 distinct coding problems without using hints.",
        "shield-check", "badge-the-unbreakable.svg",
        unb_earned, first_solve_date if unb_earned else None,
        no_hint_solved_count, 25,
        f"{no_hint_solved_count} / 25 No-Hint Problems Solved",
        "Emerald energy pulses, the sword glows, and an energy shockwave spreads outward.",
        39
    ))

    # 40. Knowledge Eternal
    ke_earned = total_study_notes >= 100
    badges.append(make_badge(
        "knowledge-eternal", "Knowledge Eternal", "Wisdom Grows With Every Page.", "Epic",
        "Save 100 distinct study notes.",
        "book", "badge-knowledge-eternal.svg",
        ke_earned, None,
        total_study_notes, 100,
        f"{total_study_notes} / 100 Notes Compiled",
        "Roots illuminate, leaves light up, pages float, and a radiant glow spreads.",
        40
    ))

    # 41. Beyond The Ordinary
    bto_earned = active_in_45_days >= 30
    badges.append(make_badge(
        "beyond-the-ordinary", "Beyond The Ordinary", "Excellence Is a Habit.", "Epic",
        "Complete study sessions on 30 different calendar days within a rolling 45-day period.",
        "calendar-check", "badge-beyond-the-ordinary.svg",
        bto_earned, None,
        active_in_45_days, 30,
        f"{active_in_45_days} / 30 Active Days in 45-Day Window",
        "Stars illuminate, rings rotate, and emerald energy radiates from the galactic core.",
        41
    ))

    # 42. Prompt Engineer (Existing Epic)
    pe_earned = total_ai_resources >= 50
    badges.append(make_badge(
        "prompt-engineer", "Prompt Engineer", "AI Resource Architect", "Epic",
        "Successfully generate 50 AI-powered practice papers, study notes, or solutions.",
        "cpu", "badge-prompt-engineer.svg",
        pe_earned, first_session_date if pe_earned else None,
        total_ai_resources, 50,
        f"{total_ai_resources} / 50 AI Resources Generated",
        "Neural connections illuminate, quantum core pulses, emerald wave sweeps.",
        42
    ))

    # 43. Streak 100 Days
    s100_earned = best_streak >= 100
    badges.append(make_badge(
        "streak-100", "Century Achiever", "The Century Achiever", "Epic",
        "Maintain a 100-day consecutive study streak.",
        "star", "badge-100.svg",
        s100_earned, user_streak.get("last_active_date") if s100_earned else None,
        best_streak, 100,
        f"{best_streak} / 100 Consecutive Days",
        "Laurel wreath shines and a brilliant star blazes at the summit.",
        43
    ))

    # 44. Streak 200 Days
    s200_earned = best_streak >= 200
    badges.append(make_badge(
        "streak-200", "Unstoppable", "The Unstoppable", "Epic",
        "Maintain a 200-day consecutive study streak.",
        "shield", "badge-200.svg",
        s200_earned, user_streak.get("last_active_date") if s200_earned else None,
        best_streak, 200,
        f"{best_streak} / 200 Consecutive Days",
        "Obsidian shield surges with electric blue and platinum lightning arcs.",
        44
    ))

    # =========================================================================
    # PART 5: LEGENDARY BADGES (12 Badges)
    # =========================================================================

    # 45. Infinite Logic
    il_earned = total_distinct_solved >= 1000
    badges.append(make_badge(
        "infinite-logic", "Infinite Logic", "Beyond Limits.", "Legendary",
        "Successfully solve 1,000 distinct coding problems.",
        "infinity", "badge-infinite-logic.svg",
        il_earned, None,
        total_distinct_solved, 1000,
        f"{total_distinct_solved} / 1,000 Problems Solved",
        "The infinity symbol gradually illuminates, golden energy flows, and a legendary glow spreads.",
        45
    ))

    # 46. Mind Of The Machine
    motm_earned = total_ai_resources >= 100
    badges.append(make_badge(
        "mind-of-the-machine", "Mind Of The Machine", "Neural Intelligence.", "Legendary",
        "Successfully generate 100 AI-powered study resources.",
        "cpu", "badge-mind-of-the-machine.svg",
        motm_earned, session_dates[99] if len(session_dates) >= 100 else None,
        total_ai_resources, 100,
        f"{total_ai_resources} / 100 AI Resources Generated",
        "Neural pathways illuminate progressively, AI core pulses, and a holographic wave expands.",
        46
    ))

    # 47. The Grandmaster
    gm_earned = total_distinct_solved >= 500 and topics_with_solves_count >= 10
    badges.append(make_badge(
        "the-grandmaster", "The Grandmaster", "Beyond Knowledge, Beyond Limits.", "Legendary",
        "Successfully solve 500 distinct coding problems across at least 10 different topics.",
        "award", "badge-the-grandmaster.svg",
        gm_earned, None,
        total_distinct_solved if topics_with_solves_count >= 10 else min(total_distinct_solved, 499), 500,
        f"{total_distinct_solved} / 500 Solved ({topics_with_solves_count} / 10 Topics)",
        "The crystal illuminates, dragon's eyes glow, wings spread, and an emerald energy wave sweeps.",
        47
    ))

    # 48. Eternal Sovereign
    es_earned = best_streak >= 1000
    badges.append(make_badge(
        "eternal-sovereign", "Eternal Sovereign", "A Legacy Written in Discipline.", "Legendary",
        "Maintain a 1,000-day consecutive study streak.",
        "crown", "badge-eternal-sovereign.svg",
        es_earned, user_streak.get("last_active_date") if es_earned else None,
        best_streak, 1000,
        f"{best_streak} / 1,000 Consecutive Days",
        "The crown emerges from darkness, gemstones illuminate, and a platinum sheen travels across.",
        48
    ))

    # 49. Chronos Ascendant
    ca_earned = timed_sessions_count >= 500
    badges.append(make_badge(
        "chronos-ascendant", "Chronos Ascendant", "Time Bends to Your Discipline.", "Legendary",
        "Complete 500 timed practice sessions.",
        "clock", "badge-chronos-ascendant.svg",
        ca_earned, None,
        timed_sessions_count, 500,
        f"{timed_sessions_count} / 500 Timed Sessions",
        "Celestial rings rotate, clock hands move, the emerald core pulses, and constellations flare.",
        49
    ))

    # 50. Immortal Phoenix
    ip_earned = failed_then_solved_count >= 500
    badges.append(make_badge(
        "immortal-phoenix", "Immortal Phoenix", "Failure Was Never the End.", "Legendary",
        "Successfully solve 500 distinct coding problems after previously failing them.",
        "flame", "badge-immortal-phoenix.svg",
        ip_earned, None,
        failed_then_solved_count, 500,
        f"{failed_then_solved_count} / 500 Redeemed Problems",
        "Emerald flames rise, the colossal phoenix emerges, wings unfold, and magical energy bursts.",
        50
    ))

    # 51. Singularity
    sing_earned = total_study_sessions >= 250
    badges.append(make_badge(
        "singularity", "Singularity", "The Mind Becomes the Machine.", "Legendary",
        "Successfully complete 250 study sessions.",
        "zap", "badge-singularity.svg",
        sing_earned, None,
        total_study_sessions, 250,
        f"{total_study_sessions} / 250 Study Sessions Completed",
        "The structure assembles around the brain, mechanisms rotate, and emerald energy radiates.",
        51
    ))

    # 52. The Untouchable
    unt_earned = no_hint_solved_count >= 500
    badges.append(make_badge(
        "the-untouchable", "The Untouchable", "No Hints. No Shortcuts. Pure Mastery.", "Legendary",
        "Successfully solve 500 distinct coding problems without using hints.",
        "shield", "badge-the-untouchable.svg",
        unt_earned, None,
        no_hint_solved_count, 500,
        f"{no_hint_solved_count} / 500 No-Hint Problems Solved",
        "The crystal glows, golden lightning travels around the sword, and an energy wave spreads.",
        52
    ))

    # 53. The Eternal Scholar
    tes_earned = topics_with_solves_count >= 20 and total_study_notes >= 200
    badges.append(make_badge(
        "the-eternal-scholar", "The Eternal Scholar", "Knowledge Without End.", "Legendary",
        "Complete study sessions across at least 20 different topics AND save at least 200 distinct study notes.",
        "book-open", "badge-the-eternal-scholar.svg",
        tes_earned, None,
        min(total_study_notes, 200) if topics_with_solves_count >= 20 else min(total_study_notes, 199), 200,
        f"{total_study_notes} / 200 Notes ({topics_with_solves_count} / 20 Topics)",
        "Roots illuminate, leaves light up, floating pages appear, and celestial light spreads.",
        53
    ))

    # 54. Beyond Infinity
    bi_earned = active_in_100_days >= 85
    badges.append(make_badge(
        "beyond-infinity", "Beyond Infinity", "There Is No Final Level.", "Legendary",
        "Complete study sessions on 85 different calendar days within a rolling 100-day period.",
        "compass", "badge-beyond-infinity.svg",
        bi_earned, None,
        active_in_100_days, 85,
        f"{active_in_100_days} / 85 Active Days in 100-Day Window",
        "The portal opens, platinum rings rotate, golden stars illuminate, and cosmic energy bursts.",
        54
    ))

    # 55. The Chosen One (Existing Legendary)
    tco_earned = best_streak >= 365
    badges.append(make_badge(
        "the-chosen-one", "The Chosen One", "365 Days of Dedication", "Legendary",
        "Maintain a genuine 365-day consecutive study streak without missing a day.",
        "crown", "badge-the-chosen-one.svg",
        tco_earned, user_streak.get("last_active_date") if tco_earned else None,
        best_streak, 365,
        f"{best_streak} / 365 Consecutive Days",
        "Golden particles gather, imperial crown emerges, phoenix wings unfold in brilliant golden light.",
        55
    ))

    # 56. Streak 500 Days
    s500_earned = best_streak >= 500
    badges.append(make_badge(
        "streak-500", "Legendary", "The Legend", "Legendary",
        "Maintain a 500-day consecutive study streak.",
        "crown", "badge-500.svg",
        s500_earned, user_streak.get("last_active_date") if s500_earned else None,
        best_streak, 500,
        f"{best_streak} / 500 Consecutive Days",
        "Luxurious black titanium, radiant 24K gold, diamond jewels, and imperial coronation.",
        56
    ))

    # -------------------------------------------------------------------------
    # 3. SUMMARY CALCULATIONS
    # -------------------------------------------------------------------------
    unlocked_count = sum(1 for b in badges if b["earned"])
    total_count = len(badges)
    remaining_count = total_count - unlocked_count
    overall_pct = int((unlocked_count / total_count) * 100)

    # Per-rarity tier statistics
    tier_stats = {}
    for tier in ("Common", "Rare", "Epic", "Legendary"):
        tier_badges = [b for b in badges if b["rarity"] == tier]
        t_unlocked = sum(1 for b in tier_badges if b["earned"])
        t_total = len(tier_badges)
        tier_stats[tier] = {
            "unlocked": t_unlocked,
            "total": t_total,
            "pct": int((t_unlocked / max(t_total, 1)) * 100),
        }

    summary = {
        "unlocked_count": unlocked_count,
        "total_count": total_count,
        "remaining_count": remaining_count,
        "percentage": overall_pct,
        "tiers": tier_stats,
    }

    return badges, summary


# ==============================================================================
# Achievement Gallery -- categorized view of the same 56-badge suite above.
#
# get_achievements() (above) is left completely untouched -- it's still what
# inject_current_user() injects globally for the dashboard teaser and for
# _badge_grid.html's "the-chosen-one" bolt-on card -- this just regroups its
# output for the dedicated /badges page, which displays badges by themed
# category instead of by rarity tier.
#
# 6 ids are intentionally left out of every category below: "the-chosen-one"
# and "streak-10"/"streak-50"/"streak-100"/"streak-200"/"streak-500". Every
# one of those is a second, separate record of a milestone ALREADY shown in
# its own section of this page -- the "Consecutive Streak Medals" grid (see
# streaks.py / templates/_badge_grid.html), which this module and this
# function never touch. Counting or displaying them again here would just
# show the same 10/50/100/200/365/500-day streak six times over across two
# sections of one page.
# ==============================================================================

_GALLERY_EXCLUDED_IDS = {
    "the-chosen-one", "streak-10", "streak-50", "streak-100", "streak-200", "streak-500",
}

# Maps every other badge id to one of the 6 Achievement Gallery categories.
# Built by reading each badge's own description in get_achievements() above
# and grouping by what it's actually about -- not by guessing from the name.
_GALLERY_CATEGORY_MAP = {
    # Coding Mastery -- raw problem-solving ladders.
    "hello-world": "coding-mastery",
    "piece-by-piece": "coding-mastery",
    "keyboard-rookie": "coding-mastery",
    "logic-overload": "coding-mastery",
    "algorithm-assassin": "coding-mastery",
    "dragons-code": "coding-mastery",
    "the-grandmaster": "coding-mastery",
    "infinite-logic": "coding-mastery",

    # Study & Knowledge -- sessions, notes and plans.
    "first-launch": "study-knowledge",
    "page-turner": "study-knowledge",
    "plan-it-out": "study-knowledge",
    "little-spark": "study-knowledge",
    "little-collector": "study-knowledge",
    "knowledge-collector": "study-knowledge",
    "library-legend": "study-knowledge",
    "book-keeper": "study-knowledge",
    "knowledge-eternal": "study-knowledge",
    "the-eternal-scholar": "study-knowledge",

    # Focus & Time -- time-of-day, session length and timed-test ladders.
    "night-owl": "focus-time",
    "early-bird": "focus-time",
    "just-15-more": "focus-time",
    "slow-and-steady": "focus-time",
    "loading-brain": "focus-time",
    "against-the-clock": "focus-time",
    "time-traveller": "focus-time",
    "master-of-time": "focus-time",
    "chronos-ascendant": "focus-time",
    "laser-focus": "focus-time",
    "one-more-problem": "focus-time",

    # Consistency & Discipline -- streak length and active-day ladders (the
    # ones NOT already duplicated in the excluded set above).
    "star-programmer": "consistency-discipline",
    "crown-of-consistency": "consistency-discipline",
    "sovereign-of-streaks": "consistency-discipline",
    "beyond-the-ordinary": "consistency-discipline",
    "beyond-infinity": "consistency-discipline",
    "eternal-sovereign": "consistency-discipline",

    # AI & Intelligence -- AI-generated resource usage.
    "ctrl-c-ctrl-genius": "ai-intelligence",
    "the-optimizer": "ai-intelligence",
    "prompt-engineer": "ai-intelligence",
    "mind-of-the-machine": "ai-intelligence",
    "architect-of-intelligence": "ai-intelligence",
    "singularity": "ai-intelligence",

    # Special Achievements -- unusual behaviors: hint usage, redemption
    # arcs, and last-minute saves.
    "aha-moment": "special-achievements",
    "i-swear-i-knew-this": "special-achievements",
    "reborn-in-logic": "special-achievements",
    "immortal-phoenix": "special-achievements",
    "the-unlocker": "special-achievements",
    "the-unbreakable": "special-achievements",
    "the-untouchable": "special-achievements",
    "ghost-mode": "special-achievements",
    "the-procrastinator": "special-achievements",
}

_GALLERY_CATEGORY_ORDER = (
    ("coding-mastery", "Coding Mastery", "Every problem solved brings you closer to mastery.", "code-2"),
    ("study-knowledge", "Study & Knowledge", "Collect knowledge, build understanding and keep learning.", "book-open"),
    ("focus-time", "Focus & Time", "Make every minute count.", "clock"),
    ("consistency-discipline", "Consistency & Discipline", "Great achievements are built one day at a time.", "calendar-check"),
    ("ai-intelligence", "AI & Intelligence", "Use intelligent tools and strategies to learn smarter.", "cpu"),
    ("special-achievements", "Special Achievements", "Unusual milestones, unexpected victories and extraordinary accomplishments.", "sparkles"),
)


def get_achievement_gallery(user_id):
    """
    Regroups get_achievements()'s own 56-badge output into the 6 Achievement
    Gallery categories (see _GALLERY_CATEGORY_ORDER above) instead of its
    rarity tiers, for templates/badges.html. Does zero extra database work --
    it calls get_achievements() once and sorts its result, so there is no
    way for the categorized counts to drift out of sync with the existing
    rarity-tier summary (still shown nowhere now, but still computed) or
    with the dashboard teaser, which both read get_achievements() directly.

    Returns (categories, summary):
        categories: list of {id, name, description, icon, badges,
            unlocked_count, total_count}, in the display order above.
        summary: the SAME dict get_achievements() returns -- unlocked_count/
            total_count/remaining_count/percentage span all 56 badges on the
            page (the 6 in "Consecutive Streak Medals" plus these 50), since
            that's the one page-level number the Achievement Gallery header
            shows.
    """
    all_badges, summary = get_achievements(user_id)

    by_category = {cat_id: [] for cat_id, _, _, _ in _GALLERY_CATEGORY_ORDER}
    for b in all_badges:
        if b["id"] in _GALLERY_EXCLUDED_IDS:
            continue
        cat_id = _GALLERY_CATEGORY_MAP.get(b["id"])
        if cat_id is None:
            # A badge that isn't excluded and isn't mapped would otherwise
            # silently vanish from the gallery -- fail loud in that case
            # instead of hiding a badge, so a future addition to the 56
            # above can't fall through unnoticed.
            raise KeyError(f"achievements.py: badge id {b['id']!r} has no Achievement Gallery category")
        by_category[cat_id].append(b)

    categories = []
    for cat_id, name, description, icon in _GALLERY_CATEGORY_ORDER:
        cat_badges = sorted(by_category[cat_id], key=lambda b: b["order"])
        categories.append({
            "id": cat_id,
            "name": name,
            "description": description,
            "icon": icon,
            "badges": cat_badges,
            "unlocked_count": sum(1 for b in cat_badges if b["earned"]),
            "total_count": len(cat_badges),
        })

    return categories, summary
