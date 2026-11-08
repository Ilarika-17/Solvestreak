"""
Solvestreak Achievement System
Independent, zero-AI-overhead achievement badge collection.

This module evaluates achievement progress strictly using existing application
records in history.db, tracker.db, and streaks.py. It NEVER calls any AI model,
NEVER consumes daily generation quota, and NEVER modifies quota counters.
"""

import sqlite3
from datetime import datetime, date
import streaks

HISTORY_DB = "history.db"
TRACKER_DB = "tracker.db"


def init_achievements_db():
    """Ensures helper tables (like completed_deadline_tasks) exist in history.db without touching existing tables."""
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
    conn.commit()
    conn.close()


def record_deadline_task_completion(user_id, task_name, deadline_iso, completed_iso=None):
    """
    Records a genuinely completed deadline task.
    Calculates minutes remaining before deadline.
    """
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


def get_achievements(user_id):
    """
    Evaluates the 6 core Solvestreak achievements for user_id.
    Returns:
        badges: list of 6 badge dictionaries.
        summary: overview statistics (unlocked_count, total_count, remaining_count, percentage).
    """
    init_achievements_db()

    h_conn = sqlite3.connect(HISTORY_DB)
    h_cursor = h_conn.cursor()

    # ---------------------------------------------------------
    # 1. Hello, World! (Common) - First coding problem completed
    # ---------------------------------------------------------
    # Check question_results with correct=1
    h_cursor.execute(
        "SELECT COUNT(*), MIN(marked_at) FROM question_results WHERE user_id = ? AND correct = 1",
        (user_id,),
    )
    qr_row = h_cursor.fetchone()
    qr_count = qr_row[0] if qr_row else 0
    first_qr_date = qr_row[1] if qr_row and qr_row[1] else None

    # Check tracker.db user_topics solved count
    tp_solved = 0
    first_tp_date = None
    try:
        t_conn = sqlite3.connect(TRACKER_DB)
        t_cur = t_conn.cursor()
        t_cur.execute(
            "SELECT SUM(problems_solved), MIN(last_updated) FROM user_topics WHERE user_id = ?",
            (user_id,),
        )
        tp_row = t_cur.fetchone()
        if tp_row and tp_row[0]:
            tp_solved = int(tp_row[0])
            first_tp_date = tp_row[1]
        t_conn.close()
    except Exception:
        pass

    # Check timed mock-test attempts
    h_cursor.execute(
        "SELECT COUNT(*), MIN(created_at) FROM mock_test_attempts WHERE user_id = ? AND within_time_limit = 1",
        (user_id,),
    )
    mt_row = h_cursor.fetchone()
    mt_count = mt_row[0] if mt_row else 0
    first_mt_date = mt_row[1] if mt_row and mt_row[1] else None

    total_problems_solved = qr_count + tp_solved + mt_count
    hw_earned = total_problems_solved >= 1
    hw_date = None
    if hw_earned:
        available_dates = [d for d in [first_qr_date, first_tp_date, first_mt_date] if d]
        hw_date = min(available_dates)[:10] if available_dates else date.today().isoformat()

    badge_hello_world = {
        "id": "hello-world",
        "name": "Hello, World!",
        "subtitle": "First Session",
        "rarity": "Common",
        "rarity_class": "rarity-common",
        "description": "Successfully complete your first coding practice problem.",
        "icon": "terminal",
        "svg": "badge-hello-world.svg",
        "earned": hw_earned,
        "earned_date": hw_date,
        "progress_current": min(total_problems_solved, 1),
        "progress_target": 1,
        "progress_pct": 100 if hw_earned else 0,
        "progress_label": "1 / 1 Problem Solved" if hw_earned else "0 / 1 Problem Solved",
        "animation_hint": "Terminal screen lights up with typing animation and a golden spark.",
        "order": 1,
    }

    # ---------------------------------------------------------
    # 2. Early Bird (Common) - Session before 8:00 AM local time
    # ---------------------------------------------------------
    early_bird_dates = []
    for table in ("runs", "custom_notes", "custom_papers"):
        h_cursor.execute(
            f"SELECT created_at FROM {table} WHERE user_id = ? AND created_at IS NOT NULL",
            (user_id,),
        )
        for row in h_cursor.fetchall():
            if not row[0]:
                continue
            try:
                dt = datetime.fromisoformat(row[0])
                if dt.hour < 8:
                    early_bird_dates.append(row[0])
            except Exception:
                pass

    eb_earned = len(early_bird_dates) >= 1
    eb_date = min(early_bird_dates)[:10] if eb_earned else None

    badge_early_bird = {
        "id": "early-bird",
        "name": "Early Bird",
        "subtitle": "Morning Champion",
        "rarity": "Common",
        "rarity_class": "rarity-common",
        "description": "Complete a study or practice session before 8:00 AM local time.",
        "icon": "sunrise",
        "svg": "badge-early-bird.svg",
        "earned": eb_earned,
        "earned_date": eb_date,
        "progress_current": min(len(early_bird_dates), 1),
        "progress_target": 1,
        "progress_pct": 100 if eb_earned else 0,
        "progress_label": f"{len(early_bird_dates)} Early Session{'s' if len(early_bird_dates) != 1 else ''} Completed" if eb_earned else "0 / 1 Early Morning Session",
        "animation_hint": "Sunrise glow illuminating radiant rays with floating dawn particles.",
        "order": 2,
    }

    # ---------------------------------------------------------
    # 3. Knowledge Collector (Rare) - 20 Study Notes Created
    # ---------------------------------------------------------
    h_cursor.execute(
        "SELECT COUNT(*) FROM custom_notes WHERE user_id = ?",
        (user_id,),
    )
    cn_count = h_cursor.fetchone()[0] or 0

    h_cursor.execute(
        "SELECT COUNT(*) FROM runs WHERE user_id = ? AND notes IS NOT NULL AND notes != ''",
        (user_id,),
    )
    rn_count = h_cursor.fetchone()[0] or 0

    total_notes = cn_count + rn_count
    kc_target = 20
    kc_earned = total_notes >= kc_target
    kc_pct = min(100, int((total_notes / kc_target) * 100))

    # Find date of 20th note if earned
    kc_date = None
    if kc_earned:
        h_cursor.execute(
            """
            SELECT created_at FROM (
                SELECT created_at FROM custom_notes WHERE user_id = ?
                UNION ALL
                SELECT created_at FROM runs WHERE user_id = ? AND notes IS NOT NULL AND notes != ''
            ) ORDER BY created_at ASC LIMIT 1 OFFSET ?
            """,
            (user_id, user_id, kc_target - 1),
        )
        kc_row = h_cursor.fetchone()
        kc_date = kc_row[0][:10] if kc_row and kc_row[0] else date.today().isoformat()

    badge_knowledge_collector = {
        "id": "knowledge-collector",
        "name": "Knowledge Collector",
        "subtitle": "Keeper of Knowledge",
        "rarity": "Rare",
        "rarity_class": "rarity-rare",
        "description": "Successfully create and compile 20 comprehensive study notes.",
        "icon": "book-open",
        "svg": "badge-knowledge-collector.svg",
        "earned": kc_earned,
        "earned_date": kc_date,
        "progress_current": min(total_notes, kc_target),
        "progress_target": kc_target,
        "progress_pct": kc_pct,
        "progress_label": f"{total_notes} / {kc_target} Notes Compiled",
        "animation_hint": "Grimoire opens, illuminated pages turn, and emerald particles ascend.",
        "order": 3,
    }

    # ---------------------------------------------------------
    # 4. The Procrastinator (Rare) - Task completed within final 10 mins
    # ---------------------------------------------------------
    # 1) Check mock test attempts: duration_minutes * 60 - 600 <= elapsed_seconds <= duration_minutes * 60
    # and within_time_limit == 1
    h_cursor.execute(
        """
        SELECT created_at FROM mock_test_attempts
        WHERE user_id = ?
          AND within_time_limit = 1
          AND elapsed_seconds >= (duration_minutes * 60 - 600)
          AND elapsed_seconds <= (duration_minutes * 60)
        ORDER BY created_at ASC LIMIT 1
        """,
        (user_id,),
    )
    mt_procrast_row = h_cursor.fetchone()

    # 2) Check completed_deadline_tasks where 0 <= minutes_before_deadline <= 10.0
    h_cursor.execute(
        """
        SELECT completed_at FROM completed_deadline_tasks
        WHERE user_id = ?
          AND minutes_before_deadline >= 0.0
          AND minutes_before_deadline <= 10.0
        ORDER BY completed_at ASC LIMIT 1
        """,
        (user_id,),
    )
    dl_procrast_row = h_cursor.fetchone()

    pr_earned = bool(mt_procrast_row or dl_procrast_row)
    pr_date = None
    if pr_earned:
        raw_date = mt_procrast_row[0] if mt_procrast_row else dl_procrast_row[0]
        pr_date = raw_date[:10] if raw_date else date.today().isoformat()

    badge_procrastinator = {
        "id": "the-procrastinator",
        "name": "The Procrastinator",
        "subtitle": "Just in Time!",
        "rarity": "Rare",
        "rarity_class": "rarity-rare",
        "description": "Successfully complete a deadline task within the final 10 minutes before its due time.",
        "icon": "hourglass",
        "svg": "badge-procrastinator.svg",
        "earned": pr_earned,
        "earned_date": pr_date,
        "progress_current": 1 if pr_earned else 0,
        "progress_target": 1,
        "progress_pct": 100 if pr_earned else 0,
        "progress_label": "Task completed in the clutch!" if pr_earned else "Finish a deadline task with <10m left",
        "animation_hint": "Flowing sand stream, spinning clock hands, and a golden triumph flash.",
        "order": 4,
    }

    # ---------------------------------------------------------
    # 5. The Chosen One (Legendary) - 365-day consecutive streak
    # ---------------------------------------------------------
    user_streak = streaks.get_streak(user_id)
    longest_streak = user_streak.get("longest", 0) if user_streak else 0
    current_streak = user_streak.get("current", 0) if user_streak else 0
    active_streak_stat = max(longest_streak, current_streak)

    co_target = 365
    co_earned = active_streak_stat >= co_target
    co_pct = min(100, int((active_streak_stat / co_target) * 100))

    co_date = None
    if co_earned:
        # Check badge earned date if available from streaks or today
        co_date = user_streak.get("last_active_date") or date.today().isoformat()

    badge_the_chosen_one = {
        "id": "the-chosen-one",
        "name": "The Chosen One",
        "subtitle": "365 Days of Dedication",
        "rarity": "Legendary",
        "rarity_class": "rarity-legendary",
        "description": "Maintain a genuine 365-day consecutive study streak without missing a day.",
        "icon": "crown",
        "svg": "badge-the-chosen-one.svg",
        "earned": co_earned,
        "earned_date": co_date,
        "progress_current": min(active_streak_stat, co_target),
        "progress_target": co_target,
        "progress_pct": co_pct,
        "progress_label": f"{active_streak_stat} / {co_target} Consecutive Days ({co_pct}%)",
        "animation_hint": "Golden particles gather, imperial crown ascends, and phoenix wings ignite.",
        "order": 5,
    }

    # ---------------------------------------------------------
    # 6. Prompt Engineer (Epic) - 50 AI-powered study resources
    # ---------------------------------------------------------
    # Count genuine successful generations: runs + custom_notes + custom_papers
    h_cursor.execute("SELECT COUNT(*) FROM runs WHERE user_id = ?", (user_id,))
    runs_total = h_cursor.fetchone()[0] or 0

    h_cursor.execute("SELECT COUNT(*) FROM custom_papers WHERE user_id = ?", (user_id,))
    cp_total = h_cursor.fetchone()[0] or 0

    total_ai_resources = runs_total + cn_count + cp_total
    pe_target = 50
    pe_earned = total_ai_resources >= pe_target
    pe_pct = min(100, int((total_ai_resources / pe_target) * 100))

    # Date of 50th AI resource
    pe_date = None
    if pe_earned:
        h_cursor.execute(
            """
            SELECT created_at FROM (
                SELECT created_at FROM runs WHERE user_id = ?
                UNION ALL
                SELECT created_at FROM custom_notes WHERE user_id = ?
                UNION ALL
                SELECT created_at FROM custom_papers WHERE user_id = ?
            ) ORDER BY created_at ASC LIMIT 1 OFFSET ?
            """,
            (user_id, user_id, user_id, pe_target - 1),
        )
        pe_row = h_cursor.fetchone()
        pe_date = pe_row[0][:10] if pe_row and pe_row[0] else date.today().isoformat()

    badge_prompt_engineer = {
        "id": "prompt-engineer",
        "name": "Prompt Engineer",
        "subtitle": "AI Resource Architect",
        "rarity": "Epic",
        "rarity_class": "rarity-epic",
        "description": "Successfully generate 50 AI-powered practice papers, study notes, or solutions.",
        "icon": "cpu",
        "svg": "badge-prompt-engineer.svg",
        "earned": pe_earned,
        "earned_date": pe_date,
        "progress_current": min(total_ai_resources, pe_target),
        "progress_target": pe_target,
        "progress_pct": pe_pct,
        "progress_label": f"{total_ai_resources} / {pe_target} AI Resources Generated",
        "animation_hint": "Neural connections illuminate, quantum core pulses, emerald wave sweeps.",
        "order": 6,
    }

    h_conn.close()

    badges = [
        badge_hello_world,
        badge_early_bird,
        badge_knowledge_collector,
        badge_procrastinator,
        badge_the_chosen_one,
        badge_prompt_engineer,
    ]

    unlocked_count = sum(1 for b in badges if b["earned"])
    total_count = len(badges)
    remaining_count = total_count - unlocked_count
    overall_pct = int((unlocked_count / total_count) * 100)

    summary = {
        "unlocked_count": unlocked_count,
        "total_count": total_count,
        "remaining_count": remaining_count,
        "percentage": overall_pct,
    }

    return badges, summary
