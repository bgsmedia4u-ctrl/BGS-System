import { useState, useEffect } from 'react';
import { fetchClasses, CANONICAL_CLASSES } from '../api/classService';

/**
 * React hook returning canonical class rows/names from public.classes
 * for the requested stream and year (or all if omitted).
 */
export function useClasses(stream, year) {
  const [classRows, setClassRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchClasses({ stream, year })
      .then((rows) => {
        if (active) setClassRows(rows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [stream, year]);

  const classNames =
    classRows.length > 0
      ? Array.from(new Set(classRows.map((r) => r.name)))
      : (stream && year ? (CANONICAL_CLASSES[`${stream}|${year}`] || []) : ['FTB - 1', 'FTB - 2', 'FTB - 3', 'CS', 'Class A', 'Class B', 'Inspire']);

  return { classRows, classNames, loading };
}
