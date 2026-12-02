import { supabase } from './supabase';
import { getCurrentAcademicYearId } from './academicYearService';
import { getWeekStart, formatDateISO } from '../utils/week';

export async function getRecentReports(userId, limit = 10) {
  try {
    let query = supabase
      .from('weekly_reports')
      .select('*')
      .eq('user_id', userId)
      .order('report_date', { ascending: false });

    if (limit) {
      query = query.limit(limit);
    }

    const { data, error } = await query;
    if (error) {
      console.error('Reports query failed:', error.message);
      return [];
    }
    return data || [];
  } catch (err) {
    console.error('Reports fetch error:', err);
    return [];
  }
}

export async function getReportByDate(userId, targetDate) {
  const { data, error } = await supabase
    .from('weekly_reports')
    .select('*')
    .eq('user_id', userId)
    .eq('report_date', targetDate)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function getReportsForWeek(userId, weekStartDate) {
  const startIso = formatDateISO(getWeekStart(weekStartDate || new Date()));
  const endObj = new Date(startIso);
  endObj.setDate(endObj.getDate() + 5);
  const endIso = formatDateISO(endObj);

  const { data, error } = await supabase
    .from('weekly_reports')
    .select('*')
    .eq('user_id', userId)
    .gte('report_date', startIso)
    .lte('report_date', endIso)
    .order('report_date', { ascending: true });

  if (error) throw error;
  return data || [];
}

export async function getAllReportsForWeek(weekStartDate) {
  const startIso = formatDateISO(getWeekStart(weekStartDate || new Date()));
  const endObj = new Date(startIso);
  endObj.setDate(endObj.getDate() + 5);
  const endIso = formatDateISO(endObj);

  const { data, error } = await supabase
    .from('weekly_reports')
    .select('*, profiles(name, email, phone)')
    .gte('report_date', startIso)
    .lte('report_date', endIso)
    .order('report_date', { ascending: true });

  if (error) throw error;
  return data || [];
}

function isMissingColumnError(error) {
  return error && (error.code === 'PGRST204' || error.code === '42703');
}

function stripOptionalReportColumns(payload) {
  const {
    week_start_date: _w,
    synced_syllabus_chapters: _s,
    academic_year_id: _a,
    ...corePayload
  } = payload;
  return corePayload;
}

export async function saveReport(payload, reportId = null) {
  const weekStartIso = payload.report_date
    ? formatDateISO(getWeekStart(payload.report_date))
    : undefined;
  const enrichedPayload = weekStartIso
    ? { ...payload, week_start_date: weekStartIso }
    : payload;

  if (reportId) {
    let { data, error } = await supabase
      .from('weekly_reports')
      .update(enrichedPayload)
      .eq('id', reportId)
      .select('id')
      .single();
    if (isMissingColumnError(error)) {
      ({ data, error } = await supabase
        .from('weekly_reports')
        .update(stripOptionalReportColumns(enrichedPayload))
        .eq('id', reportId)
        .select('id')
        .single());
    }
    if (error) throw error;
    return data;
  } else {
    const effectiveAyId = enrichedPayload.academic_year_id || (await getCurrentAcademicYearId());
    let insertPayload = effectiveAyId ? { ...enrichedPayload, academic_year_id: effectiveAyId } : enrichedPayload;
    let { data, error } = await supabase
      .from('weekly_reports')
      .upsert(insertPayload, { onConflict: 'user_id,report_date' })
      .select('id')
      .single();

    if (isMissingColumnError(error)) {
      insertPayload = stripOptionalReportColumns(insertPayload);
      ({ data, error } = await supabase
        .from('weekly_reports')
        .upsert(insertPayload, { onConflict: 'user_id,report_date' })
        .select('id')
        .single());
    }

    if (error && (error.code === '23503' || error.code === '42501')) {
      try {
        await supabase.rpc('ensure_teacher_profile');
        const retry = await supabase
          .from('weekly_reports')
          .upsert(insertPayload, { onConflict: 'user_id,report_date' })
          .select('id')
          .single();
        data = retry.data;
        error = retry.error;
      } catch {
        // Preserve original Supabase error below
      }
    }

    if (error) throw error;
    return data;
  }
}
