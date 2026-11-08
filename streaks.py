"""
Streak tracking -- the "Solvestreak" in the app's own name, and the one
clearly missing piece given how much activity the app already logs per
user. A "streak" is just the number of consecutive calendar days on which
a signed-in user generated *something*: a full daily run (notes + paper +
solutions), a Custom Notes set, or a Custom Paper. No separate table is
needed for this -- history.db's existing runs/custom_notes/custom_papers
tables already have created_at + user_id on every row, so a streak is
purely derived from data that's already there.

This intentionally lives in its own small module (same pattern as usage.py
and feedback.py) rather than being bolted onto history.py, since it reads
history.db but is a distinct concern from saving/loading run content.
"""
import sqlite3
from datetime import date, timedelta

DB_PATH = "history.db"

# Any one of these tables counts as "practiced today" for streak purposes.
_ACTIVITY_TABLES = ("runs", "custom_notes", "custom_papers")

# Streak-length milestones that earn a permanent luxury achievement medal.
# Each entry is (days, title, tagline, tier, icon, description):
# - 10 Days: Getting Started ("The Spark")
# - 50 Days: Rising Dedication ("The Rising Flame")
# - 100 Days: Century Achiever ("The Century Achiever")
# - 200 Days: Unstoppable ("The Unstoppable")
# - 500 Days: Legendary ("The Legend")
BADGE_MILESTONES = (
    (
        10,
        "Getting Started",
        "The Spark",
        "bronze",
        "flame",
        "Warm bronze and amber finish. The spark that begins an extraordinary coding journey.",
    ),
    (
        50,
        "Rising Dedication",
        "The Rising Flame",
        "silver",
        "zap",
        "Polished sterling silver with solar gold energy rings. Consistency forged into discipline.",
    ),
    (
        100,
        "Century Achiever",
        "The Century Achiever",
        "gold",
        "star",
        "Rich antique gold medallion crowned with laurel leaves and an achievement star. Major milestone mastery.",
    ),
    (
        200,
        "Unstoppable",
        "The Unstoppable",
        "obsidian",
        "shield",
        "Deep faceted obsidian shield with chamfered platinum and electric lightning surges. Rare and prestigious.",
    ),
    (
        500,
        "Legendary",
        "The Legend",
        "legendary",
        "crown",
        "Luxurious black titanium, radiant 24K gold, diamond jewels and an imperial crown. The ultimate achievement.",
    ),
)


def _activity_dates(user_id):
    """All distinct calendar dates (YYYY-MM-DD strings) on which this user
    generated anything, across every activity table."""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    dates = set()
    for table in _ACTIVITY_TABLES:
        cursor.execute(
            f"SELECT DISTINCT date(created_at) FROM {table} WHERE user_id = ? AND created_at IS NOT NULL",
            (user_id,),
        )
        dates.update(row[0] for row in cursor.fetchall() if row[0])
    conn.close()
    return dates


def get_streak(user_id):
    """
    Returns:
        current: consecutive days of activity, counted back from today if
            active today, or back from yesterday if not active yet today
            (the streak isn't considered broken until a FULL day passes
            with zero activity -- same logic Duolingo etc. use, so someone
            doesn't lose their streak just for not having opened the app
            yet this morning).
        longest: the longest consecutive-day run this user has ever had.
        active_today: whether they've already generated something today.
        at_risk: True when the streak is alive only because of yesterday's
            activity -- i.e. it drops to 0 at midnight if nothing happens
            before then.
        last_active_date: the most recent date with any activity, or None.
    """
    dates = _activity_dates(user_id)
    if not dates:
        return {
            "current": 0,
            "longest": 0,
            "active_today": False,
            "at_risk": False,
            "last_active_date": None,
        }

    today = date.today()
    active_today = today.isoformat() in dates

    anchor = today if active_today else today - timedelta(days=1)
    current = 0
    cursor_date = anchor
    while cursor_date.isoformat() in dates:
        current += 1
        cursor_date -= timedelta(days=1)

    at_risk = (not active_today) and current > 0

    longest = 0
    streak_run = 0
    prev = None
    for d_str in sorted(dates):
        d = date.fromisoformat(d_str)
        streak_run = streak_run + 1 if prev is not None and (d - prev).days == 1 else 1
        longest = max(longest, streak_run)
        prev = d

    return {
        "current": current,
        "longest": longest,
        "active_today": active_today,
        "at_risk": at_risk,
        "last_active_date": max(dates),
    }


def get_badges(user_id):
    """
    Which streak-milestone badges (BADGE_MILESTONES above) this user has
    ever earned -- same "no separate table, purely derived from activity
    history" approach as get_streak() above, so a badge is earned the
    moment any streak run (past or current) ever reached that length, and
    then stays earned forever even if the streak later breaks. That's the
    whole point of a trophy: it doesn't get taken back.

    Returns a list, one entry per BADGE_MILESTONES threshold in order:
        {"days": int, "title": str, "tagline": str, "label": str,
         "tier": str, "icon": str, "description": str, "earned": bool,
         "earned_date": "YYYY-MM-DD" or None, "days_to_go": int,
         "progress_percent": int, "is_next": bool}
    """
    dates = _activity_dates(user_id)
    earned_on = {item[0]: None for item in BADGE_MILESTONES}

    longest_streak = 0
    if dates:
        prev = None
        streak_run = 0
        for d_str in sorted(dates):
            d = date.fromisoformat(d_str)
            streak_run = streak_run + 1 if prev is not None and (d - prev).days == 1 else 1
            longest_streak = max(longest_streak, streak_run)
            for days in earned_on:
                if streak_run >= days and earned_on[days] is None:
                    earned_on[days] = d.isoformat()
            prev = d

    # "Days to go" and progress toward the next medal track the user's
    # CURRENT streak, not the longest one they ever had -- longest can be a
    # past, already-ended run and says nothing about what's actually still
    # in progress. (Earned status above still goes by longest_streak,
    # since a badge, once earned, is permanent and never taken back.)
    current_streak = get_streak(user_id)["current"]

    badges = []
    found_next = False
    for days, title, tagline, tier, icon, desc in BADGE_MILESTONES:
        earned = earned_on[days] is not None
        earned_date = earned_on[days]
        days_to_go = max(0, days - current_streak)
        progress_pct = min(100, int((current_streak / days) * 100)) if days > 0 else 0
        is_next = False
        if not earned and not found_next:
            is_next = True
            found_next = True

        badges.append({
            "days": days,
            "title": title,
            "tagline": tagline,
            "label": title,  # backwards compatibility with older templates expecting b.label
            "tier": tier,
            "icon": icon,
            "description": desc,
            "earned": earned,
            "earned_date": earned_date,
            "days_to_go": days_to_go,
            "progress_percent": progress_pct,
            "is_next": is_next,
        })
    return badges


def get_next_milestone(user_id):
    """Returns the next unearned milestone badge for the user, or None if all 5 are earned."""
    badges = get_badges(user_id)
    for b in badges:
        if not b["earned"]:
            return b
    return None
