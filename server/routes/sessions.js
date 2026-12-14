// ============================================================
// StudySprint - Study Session Scheduling Routes (FR-005)
// ============================================================
const express = require('express');
const db = require('../config/database');
const { authenticate } = require('../middleware/auth');
const { parsePagination, buildPaginationMeta } = require('../utils/pagination');

const router = express.Router();

router.use(authenticate);

// ── GET /api/sessions ───────────────────────────────────────
router.get('/', (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, 25);
    const total = db.prepare('SELECT COUNT(*) as count FROM study_sessions WHERE userId = ?').get(req.user.id).count;

    const sessions = db.prepare(
      `SELECT ss.*, s.name as subjectName, t.name as topicName
       FROM study_sessions ss
       LEFT JOIN subjects s ON ss.subjectId = s.id
       LEFT JOIN topics t ON ss.topicId = t.id
       WHERE ss.userId = ?
       ORDER BY ss.scheduledAt ASC
       LIMIT ? OFFSET ?`
    ).all(req.user.id, limit, offset);

    res.json({
      sessions,
      pagination: buildPaginationMeta(page, limit, total)
    });
  } catch (error) {
    console.error('[Get Sessions Error]', error);
    res.status(500).json({ message: 'Failed to load study sessions.' });
  }
});

// ── POST /api/sessions ──────────────────────────────────────
router.post('/', (req, res) => {
  try {
    const { title, subjectId = null, topicId = null, scheduledAt, durationMinutes = 45 } = req.body;

    if (!title || !title.trim() || !scheduledAt) {
      return res.status(400).json({ message: 'Session title and scheduled date/time are required.' });
    }
    if (title.trim().length > 200) {
      return res.status(400).json({ message: 'Session title must not exceed 200 characters.' });
    }

    const dur = Number(durationMinutes);
    if (isNaN(dur) || dur < 10 || dur > 480) {
      return res.status(400).json({ message: 'Duration must be between 10 and 480 minutes.' });
    }

    const parsedScheduledAt = new Date(scheduledAt);
    if (Number.isNaN(parsedScheduledAt.getTime())) {
      return res.status(400).json({ message: 'Scheduled date/time is invalid.' });
    }

    if (subjectId) {
      const ownedSubject = db.prepare('SELECT id FROM subjects WHERE id = ? AND userId = ?').get(subjectId, req.user.id);
      if (!ownedSubject) {
        return res.status(404).json({ message: 'Subject not found.' });
      }
    }

    if (topicId) {
      const ownedTopic = subjectId
        ? db.prepare('SELECT id FROM topics WHERE id = ? AND subjectId = ? AND userId = ?').get(topicId, subjectId, req.user.id)
        : db.prepare('SELECT id FROM topics WHERE id = ? AND userId = ?').get(topicId, req.user.id);
      if (!ownedTopic) {
        return res.status(404).json({ message: 'Topic not found.' });
      }
    }

    const startMs = parsedScheduledAt.getTime();
    const endMs = startMs + dur * 60 * 1000;
    const existingSessions = db.prepare(
      "SELECT scheduledAt, durationMinutes FROM study_sessions WHERE userId = ? AND status = 'planned'"
    ).all(req.user.id);
    const overlaps = existingSessions.some((session) => {
      const existingStart = new Date(session.scheduledAt).getTime();
      if (Number.isNaN(existingStart)) return false;
      const existingEnd = existingStart + Number(session.durationMinutes || 45) * 60 * 1000;
      return startMs < existingEnd && endMs > existingStart;
    });
    if (overlaps) {
      return res.status(409).json({ message: 'This study session overlaps with another planned session.' });
    }

    const result = db.prepare(
      'INSERT INTO study_sessions (userId, subjectId, topicId, title, scheduledAt, durationMinutes, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(req.user.id, subjectId || null, topicId || null, title.trim(), scheduledAt, dur, 'planned');

    const session = db.prepare(
      `SELECT ss.*, s.name as subjectName, t.name as topicName
       FROM study_sessions ss
       LEFT JOIN subjects s ON ss.subjectId = s.id
       LEFT JOIN topics t ON ss.topicId = t.id
       WHERE ss.id = ?`
    ).get(result.lastInsertRowid);

    res.status(201).json({ message: 'Study session scheduled.', session });
  } catch (error) {
    console.error('[Create Session Error]', error);
    res.status(500).json({ message: 'Failed to schedule study session.' });
  }
});

// ── PATCH /api/sessions/:id/status ──────────────────────────
router.patch('/:id/status', (req, res) => {
  try {
    const { status } = req.body;
    if (!['planned', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status.' });
    }

    const existing = db.prepare('SELECT id FROM study_sessions WHERE id = ? AND userId = ?').get(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ message: 'Study session not found.' });
    }

    db.prepare('UPDATE study_sessions SET status = ? WHERE id = ?').run(status, req.params.id);
    res.json({ message: `Session marked as ${status}.` });
  } catch (error) {
    console.error('[Update Session Error]', error);
    res.status(500).json({ message: 'Failed to update study session.' });
  }
});

// ── DELETE /api/sessions/:id ────────────────────────────────
router.delete('/:id', (req, res) => {
  try {
    const existing = db.prepare('SELECT id FROM study_sessions WHERE id = ? AND userId = ?').get(req.params.id, req.user.id);
    if (!existing) {
      return res.status(404).json({ message: 'Study session not found.' });
    }

    db.prepare('DELETE FROM study_sessions WHERE id = ?').run(req.params.id);
    res.json({ message: 'Study session removed.' });
  } catch (error) {
    console.error('[Delete Session Error]', error);
    res.status(500).json({ message: 'Failed to delete study session.' });
  }
});

module.exports = router;
