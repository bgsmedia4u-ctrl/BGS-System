import { getWeekStart, formatDateISO } from './week';

/**
 * Returns true if the given Date or YYYY-MM-DD string falls on Saturday (day 6).
 */
export function isSaturdayDate(dateOrIso = new Date()) {
  if (typeof dateOrIso === 'string') {
    const parts = dateOrIso.split('-').map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
      return localDate.getDay() === 6;
    }
  }
  return new Date(dateOrIso).getDay() === 6;
}

/**
 * Safely parses topics_covered from a report row.
 * Returns { isNonTeaching: boolean, topicsList: [{ class_name, topics }], tasks: [{ day, task }] }.
 */
export function parseTopicsCovered(rawTopics) {
  if (!rawTopics) return { isNonTeaching: false, topicsList: [], tasks: [] };

  try {
    const parsed = typeof rawTopics === 'string' ? JSON.parse(rawTopics) : rawTopics;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.isNonTeaching !== undefined) {
      return {
        isNonTeaching: Boolean(parsed.isNonTeaching),
        topicsList: [],
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : []
      };
    }
    if (Array.isArray(parsed)) {
      return {
        isNonTeaching: false,
        topicsList: parsed.filter(item => item && (item.class_name || item.topics)),
        tasks: []
      };
    }
  } catch {
    // Plain text fallback
  }

  return {
    isNonTeaching: false,
    topicsList: [{ class_name: '', topics: String(rawTopics) }],
    tasks: []
  };
}

function sumMetricArrays(arraysList) {
  const byClass = new Map();
  for (const arr of arraysList) {
    if (!Array.isArray(arr)) continue;
    for (const item of arr) {
      const className = (item?.class_name || '').trim();
      const countVal = Number(item?.count);
      if (!className && !item?.count) continue;
      const key = className || 'General';
      byClass.set(key, (byClass.get(key) || 0) + (isNaN(countVal) ? 0 : countVal));
    }
  }
  return Array.from(byClass.entries()).map(([class_name, count]) => ({
    class_name,
    count: String(count)
  }));
}

/**
 * Aggregates multiple daily report rows (for the same teacher within a week)
 * into a single consolidated weekly report matching the pdfService / admin shape.
 */
export function aggregateDailyReportsToWeekly(dailyReports) {
  const rows = Array.isArray(dailyReports)
    ? [...dailyReports].sort((a, b) => (a.report_date || '').localeCompare(b.report_date || ''))
    : [];

  if (rows.length === 0) return null;

  const first = rows[0];
  const subjects = [];
  const topicsByClass = new Map();
  const nonTeachingByDay = new Map();
  let hasNonTeaching = false;
  const challengesList = [];

  for (const row of rows) {
    if (row.subject) {
      row.subject.split(',').map(s => s.trim()).filter(Boolean).forEach(s => {
        if (!subjects.includes(s)) subjects.push(s);
      });
    }

    const parsed = parseTopicsCovered(row.topics_covered);
    if (parsed.isNonTeaching) {
      hasNonTeaching = true;
      parsed.tasks.forEach(t => {
        if (t?.day && t?.task) {
          const prev = nonTeachingByDay.get(t.day) || [];
          prev.push(t.task);
          nonTeachingByDay.set(t.day, prev);
        }
      });
    } else {
      parsed.topicsList.forEach(entry => {
        const clsKey = (entry.class_name || 'General').trim();
        const topicText = (entry.topics || '').trim();
        if (!topicText) return;
        const existing = topicsByClass.get(clsKey) || [];
        existing.push(`${row.report_date}: ${topicText}`);
        topicsByClass.set(clsKey, existing);
      });
    }

    if (row.challenges && row.challenges.trim()) {
      challengesList.push(`[${row.report_date}] ${row.challenges.trim()}`);
    }
  }

  let topicsCoveredJson;
  if (topicsByClass.size > 0) {
    topicsCoveredJson = JSON.stringify(
      Array.from(topicsByClass.entries()).map(([class_name, lines]) => ({
        class_name,
        topics: lines.join(' | ')
      }))
    );
  } else if (hasNonTeaching) {
    topicsCoveredJson = JSON.stringify({
      isNonTeaching: true,
      tasks: Array.from(nonTeachingByDay.entries()).map(([day, tasks]) => ({
        day,
        task: tasks.join(' | ')
      }))
    });
  } else {
    topicsCoveredJson = '[]';
  }

  const joinBooks = (field) => {
    const books = [];
    rows.forEach(r => {
      if (r[field] && r[field].trim()) {
        const b = r[field].trim();
        if (!books.includes(b)) books.push(b);
      }
    });
    return books.join(', ');
  };

  const reportDates = rows.map(r => r.report_date).filter(Boolean);
  const submittedRows = rows.filter(r => r.status === 'submitted');
  const saturdaySubmitted = submittedRows.some(r => isSaturdayDate(r.report_date));

  return {
    id: `weekly_${first.user_id}_${reportDates[0] || 'week'}`,
    user_id: first.user_id,
    profiles: first.profiles || null,
    subject: subjects.join(', '),
    report_date: reportDates[reportDates.length - 1] || first.report_date,
    week_start_date: first.week_start_date || (first.report_date ? formatDateISO(getWeekStart(first.report_date)) : null),
    reportDates,
    dailyCount: rows.length,
    submittedDailyCount: submittedRows.length,
    saturdaySubmitted,
    status: submittedRows.length > 0 ? 'submitted' : 'draft',
    topics_covered: topicsCoveredJson,
    is_on_schedule: rows.every(r => r.is_on_schedule !== false),
    challenges: challengesList.join('\n'),

    skip_cet: rows.every(r => Boolean(r.skip_cet)),
    cet_book: joinBooks('cet_book'),
    cet_questions: sumMetricArrays(rows.map(r => r.cet_questions)),
    cet_tests: sumMetricArrays(rows.map(r => r.cet_tests)),
    cet_doubt: sumMetricArrays(rows.map(r => r.cet_doubt)),

    skip_neet: rows.every(r => Boolean(r.skip_neet)),
    neet_book: joinBooks('neet_book'),
    neet_questions: sumMetricArrays(rows.map(r => r.neet_questions)),
    neet_tests: sumMetricArrays(rows.map(r => r.neet_tests)),
    neet_doubt: sumMetricArrays(rows.map(r => r.neet_doubt)),

    skip_jee: rows.every(r => Boolean(r.skip_jee)),
    jee_book: joinBooks('jee_book'),
    jee_questions: sumMetricArrays(rows.map(r => r.jee_questions)),
    jee_tests: sumMetricArrays(rows.map(r => r.jee_tests)),
    jee_doubt: sumMetricArrays(rows.map(r => r.jee_doubt))
  };
}

/**
 * Groups mixed daily reports by teacher and ISO week start, returning consolidated weekly reports.
 */
export function groupReportsByTeacherAndWeek(dailyReports) {
  const buckets = new Map();
  for (const row of (dailyReports || [])) {
    if (!row || !row.user_id || !row.report_date) continue;
    const weekStart = row.week_start_date || formatDateISO(getWeekStart(row.report_date));
    const key = `${row.user_id}::${weekStart}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push({ ...row, week_start_date: weekStart });
  }

  return Array.from(buckets.values())
    .map(group => aggregateDailyReportsToWeekly(group))
    .filter(Boolean)
    .sort((a, b) => {
      const wkCmp = (b.week_start_date || '').localeCompare(a.week_start_date || '');
      if (wkCmp !== 0) return wkCmp;
      return (a.profiles?.name || '').localeCompare(b.profiles?.name || '');
    });
}
