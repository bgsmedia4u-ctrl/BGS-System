import { supabase } from './supabase';
import { getCurrentAcademicYearId } from './academicYearService';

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

export async function saveReport(payload, reportId = null) {
  if (reportId) {
    const { data, error } = await supabase
      .from('weekly_reports')
      .update(payload)
      .eq('id', reportId)
      .select('id')
      .single();
    if (error) throw error;
    return data;
  } else {
    const effectiveAyId = payload.academic_year_id || (await getCurrentAcademicYearId());
    const insertPayload = effectiveAyId ? { ...payload, academic_year_id: effectiveAyId } : payload;
    const { data, error } = await supabase
      .from('weekly_reports')
      .insert(insertPayload)
      .select('id')
      .single();
    if (error) throw error;
    return data;
  }
}
