"""Usage event store for the beta (see docs/specs/beta-telemetry-and-updates.md).

Usage events are small, fixed-shape facts about how Cora is used. They are
written to the local `usage_events` table whatever the share toggle says; the
toggle (and enterprise lockdown, and the build's receiver config) only decide
whether the sender delivers them. Every payload is checked against CATALOG:
known event name, known keys, scalar values, short strings.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import uuid
from pathlib import Path

import db

MAX_STRING = 200
LONG_STRINGS = {("feedback", "comment"): 500, ("crash_report", "frames"): 500, ("csat", "comment"): 500}
QUEUE_MAX_AGE_DAYS = 7
QUEUE_MAX_BYTES = 5_000_000

CATALOG: dict[str, frozenset[str]] = {name: frozenset(keys.split()) for name, keys in {
    "app_started": "macos chip ram_gb processing_mode recommended_mode microphone_kind lockdown"
                   " perm_mic perm_screen perm_accessibility perm_automation ui_shell live_mode",
    "recording_started": "recording_id meeting_app surface microphone_kind started_from"
                         " perm_mic perm_screen perm_accessibility perm_automation",
    "recording_stopped": "recording_id meeting_app surface duration_s chunks pauses mic_reconnects ended_by"
                         " app_cpu_avg app_cpu_max app_rss_max_mb helpers_cpu_avg helpers_rss_max_mb python_rss_max_mb",
    "participants_captured": "recording_id count method warnings linked_people",
    # Live transcript of one Recording session (docs/specs/live-transcript.md): counts only,
    # never text or names. failures: "code:count,..." of fixed engine codes.
    "live_transcript": "recording_id mode engine finals words lag_p50_ms lag_p95_ms lag_pauses dropped_s"
                       " failures write_errors echo_dropped echo_delay_ms echo_reduction_db echo_far_s",
    "processing_finished": "recording_id status error_code transcriber_provider transcriber_model text_provider"
                           " text_model transcription_s summarization_s total_s tokens_in tokens_out"
                           " window_fallbacks speech_s silence_s retries peak_rss_mb duration_s"
                           " check_malformed check_timestamps check_outside_window check_runaway check_empty"
                           " check_collapsed check_coverage check_other check_clamped asr_tokens_in asr_tokens_out template"
                           " cpu_user_s cpu_sys_s stage_starting_s stage_transcribing_s stage_aligning_speakers_s"
                           " stage_romanizing_s stage_identifying_speakers_s stage_loading_notes_model_s"
                           " stage_generating_notes_s stage_persisting_s queue_wait_s model_load_s"
                           " sys_free_mb_start sys_free_mb_min sys_free_mb_at_peak swap_mb_start swap_mb_max"
                           " pressure_max thermal_max on_battery call_live",
    "notes_viewed": "recording_id",
    "notes_edited": "recording_id edit_ratio",
    "transcript_corrected": "recording_id corrections",
    "action_items_counted": "recording_id count",
    "notes_exported": "recording_id kind content notepad outcome",
    "manual_notes_written": "recording_id chars phase",
    "screenshot_taken": "recording_id count ocr",
    "person_added": "source",
    "setting_changed": "key value",
    "people_snapshot": "people recordings disk_mb",
    "error": "scope code",
    "feedback": "recording_id target rating reasons comment",
    "events_dropped": "count",
    "capture_dropped": "recording_id reason",
    "update_available": "from_version to_version",
    "update_started": "from_version to_version",
    "update_finished": "from_version to_version status error_code",
    "call_detected": "app trigger confirmed seconds_to_prompt",
    "call_prompt_action": "action",
    "detect_fallback": "reason",
    "onboarding_completed": "processing_mode",
    "tour_closed": "slide slides outcome",
    "ui_activity": "day active_min doing browsing",
    "ui_action_count": "day action kind count",
    "search_used": "where",
    "model_downloaded": "kind model size_mb seconds outcome",
    "crash_report": "process exception_type signal termination_reason frames",
    "speaker_linked": "source",
    # A click on a plugin Surface action (UI shell v2): fixed plugin and action
    # ids only, never values, item text or account names. outcome ok | error.
    "plugin_action": "plugin action context outcome",
    # What's new card closed after an update (python/pulse.py): was it helpful.
    "whats_new": "version helpful",
    # Satisfaction survey: 1-5, optional comment (the person's own words, typed
    # after a "no customer names" hint), or later / never.
    "csat": "score comment outcome trigger version meetings",
}.items()}


def _now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


def _iso(when: dt.datetime) -> str:
    return when.strftime("%Y-%m-%dT%H:%M:%SZ")


def validate(name, payload) -> dict:
    if not isinstance(name, str) or name not in CATALOG:
        raise ValueError(f"unknown usage event: {name!r}")
    if not isinstance(payload, dict):
        raise ValueError("payload must be an object")
    extra = sorted(set(payload) - CATALOG[name])
    if extra:
        raise ValueError(f"{name}: unknown payload keys {extra}")
    for key, value in payload.items():
        if value is not None and not isinstance(value, (str, int, float, bool)):
            raise ValueError(f"{name}.{key}: value must be a string, number, boolean or null")
        limit = LONG_STRINGS.get((name, key), MAX_STRING)
        if isinstance(value, str) and len(value) > limit:
            raise ValueError(f"{name}.{key}: string longer than {limit} characters")
    return dict(payload)


def record(name: str, payload: dict) -> int:
    """Validate and store one Usage event; returns its id. ValueError if invalid."""
    payload = validate(name, payload)
    with db.get_db() as conn:
        event_id = insert(conn, name, payload)
        conn.commit()
    if name == "processing_finished":
        _sample_capture(payload)
    _count_activity(name, payload)
    return event_id


def insert(conn, name: str, payload: dict) -> int:
    """Validate and insert one row on `conn` without committing, so a caller
    (python/activity.py) can write events and its own rows in one transaction."""
    payload = validate(name, payload)
    cur = conn.execute("INSERT INTO usage_events (created_at, name, payload) VALUES (?, ?, ?)",
                       (_iso(_now()), name, json.dumps(payload, separators=(",", ":"))))
    return cur.lastrowid


def _count_activity(name: str, payload: dict) -> None:
    """An event that marks a doing action (recording start, Notepad save,
    rating, ...) also counts toward the day's Effort (python/activity.py).
    Never lets counting fail the event."""
    try:
        import activity
        activity.count_event(name, payload)
    except Exception as e:  # noqa: BLE001
        print(f"[usage_events] activity count failed: {type(e).__name__}: {e}", flush=True)


def _sample_capture(payload: dict) -> None:
    """A finished Recording may fall in the Captured Recording sample
    (python/capture.py). Never lets sampling fail the event."""
    try:
        import capture
        capture.sample(payload)
    except Exception as e:  # noqa: BLE001
        print(f"[usage_events] capture sampling failed: {type(e).__name__}: {e}", flush=True)


def _rows(where: str = "", params: tuple = ()) -> list[dict]:
    with db.get_db() as conn:
        rows = conn.execute(f"SELECT * FROM usage_events {where} ORDER BY id", params).fetchall()
    return [{"id": r["id"], "name": r["name"], "ts": r["created_at"], "payload": json.loads(r["payload"]),
             "sent_at": r["sent_at"]} for r in rows]


def unsent_count() -> int:
    with db.get_db() as conn:
        return conn.execute("SELECT COUNT(*) FROM usage_events WHERE sent_at IS NULL").fetchone()[0]


# ---- install identity and settings ---------------------------------------------

def install_id() -> str:
    """This Install's random id, created on first use and kept forever."""
    value = db.get_setting("install_id")
    if not value:
        value = str(uuid.uuid4())
        db.set_setting("install_id", value)
    return value


def build_variant() -> str:
    return "team" if os.environ.get("CORA_BUILD_VARIANT") == "team" else "public"


def share_usage() -> bool:
    """The effective share toggle: the saved choice (default on for team
    builds, off for public ones), always off under enterprise lockdown."""
    import policy
    if policy.lockdown_enabled():
        return False
    saved = db.get_setting("share_usage")
    return build_variant() == "team" if saved is None else bool(saved)


DISPLAY_NAME_MAX = 100


def seed_display_name() -> None:
    """Beta (team) builds: the Install's display name defaults, once, to the
    user's own name (the name typed during onboarding, or the self Person's),
    so testers show up named on the Usage dashboard without opening Settings.
    Runs when onboarding saves the name and at server start (teammates who
    onboarded before 0.4.4). It only fills an empty Settings name and then
    never runs again, so what is sent is always what Settings > Beta shows:
    a name typed there is kept, and clearing it stays cleared. Before
    onboarding there is no name yet, so it waits. Never under lockdown."""
    import policy
    if build_variant() != "team" or policy.lockdown_enabled() or db.get_setting("beta_display_name_seeded"):
        return
    if not db.get_setting("beta_display_name"):
        from api.core import current_self_name
        own = (current_self_name() or "").strip()[:DISPLAY_NAME_MAX].strip()
        if not own:
            return
        db.set_setting("beta_display_name", own)
    db.set_setting("beta_display_name_seeded", True)


def has_receiver() -> bool:
    """Whether this build carries the Cora team's receiver (Team builds only).
    Without one nothing can ever be sent, so the UI must not offer to send."""
    return bool(os.environ.get("CORA_BETA_RECEIVER_URL", "").strip()
                and os.environ.get("CORA_BETA_TOKEN", "").strip())


def sharing_off_reason() -> str | None:
    """Why the sender may deliver nothing, or None when it may:
    "lockdown" (enterprise lockdown), "switched_off" (the Settings toggle), or
    "no_receiver" (this build carries no receiver URL or token: a copy built
    from source, or a `--team` copy built without them, as on one 0.4.4 Mac)."""
    import policy
    if policy.lockdown_enabled():
        return "lockdown"
    if not share_usage():
        return "switched_off"
    if not has_receiver():
        return "no_receiver"
    return None


def sharing_enabled() -> bool:
    """Whether the sender may deliver anything: the toggle is on, lockdown is
    off, and this build carries a receiver URL and token."""
    return sharing_off_reason() is None


def _versions() -> tuple[str | None, str | None]:
    """The Electron-stamped version and commit (repo lookup from source)."""
    import ai_trace
    info = ai_trace.app_versions()
    return info.get("app_version"), info.get("git_commit")


# ---- the send queue --------------------------------------------------------------

def pending_batch(limit_bytes: int = 5_000_000) -> dict:
    """Unsent events, oldest first, up to about `limit_bytes` of JSON, wrapped
    with the Install's identity. At least one event when any is pending."""
    version, commit = _versions()
    events, size = [], 0
    for row in _rows("WHERE sent_at IS NULL"):
        row.pop("sent_at")
        size += len(json.dumps(row))
        if events and size > limit_bytes:
            break
        events.append(row)
    return {"install_id": install_id(), "display_name": db.get_setting("beta_display_name"),
            "app_version": version, "git_commit": commit, "build_variant": build_variant(), "events": events}


def mark_sent(ids) -> None:
    ids = list(ids)
    if not ids:
        return
    with db.get_db() as conn:
        conn.execute(f"UPDATE usage_events SET sent_at = ? WHERE id IN ({','.join('?' * len(ids))})",
                     (_iso(_now()), *ids))
        conn.commit()


def prune_local(days: int = 30) -> int:
    """Delete rows, sent or not, older than `days`. Returns how many."""
    cutoff = _iso(_now() - dt.timedelta(days=days))
    with db.get_db() as conn:
        removed = conn.execute("DELETE FROM usage_events WHERE created_at < ?", (cutoff,)).rowcount
        conn.commit()
    return removed


def enforce_queue_limits() -> int:
    """Drop unsent rows older than 7 days, then the oldest unsent rows while
    the unsent payload exceeds 5 MB. If any went, the unsent queue holds one
    `events_dropped` with the running total: an earlier unsent one is folded
    into it (so a long spell with sharing off leaves one row, not one per
    pass). Returns how many events were dropped by this call."""
    cutoff = _iso(_now() - dt.timedelta(days=QUEUE_MAX_AGE_DAYS))
    kept = "sent_at IS NULL AND name != 'events_dropped'"
    with db.get_db() as conn:
        dropped = conn.execute(f"DELETE FROM usage_events WHERE {kept} AND created_at < ?",
                               (cutoff,)).rowcount
        rows = conn.execute("SELECT id, LENGTH(name) + LENGTH(payload) + 64 AS size FROM usage_events"
                            f" WHERE {kept} ORDER BY id DESC").fetchall()
        total, over = 0, []
        for row in rows:
            total += row["size"]
            if total > QUEUE_MAX_BYTES:
                over.append(row["id"])
        if over:
            conn.execute(f"DELETE FROM usage_events WHERE id IN ({','.join('?' * len(over))})", over)
        dropped += len(over)
        earlier = 0
        if dropped:
            for row in conn.execute("SELECT payload FROM usage_events"
                                    " WHERE sent_at IS NULL AND name = 'events_dropped'").fetchall():
                earlier += int(json.loads(row["payload"]).get("count") or 0)
            conn.execute("DELETE FROM usage_events WHERE sent_at IS NULL AND name = 'events_dropped'")
        conn.commit()
    if dropped:
        record("events_dropped", {"count": dropped + earlier})
    return dropped


def export_jsonl(path) -> Path:
    """Every stored row, sent and unsent, one JSON object per line: what
    "Show what Cora shares" reveals."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row) + "\n" for row in _rows()))
    return path
