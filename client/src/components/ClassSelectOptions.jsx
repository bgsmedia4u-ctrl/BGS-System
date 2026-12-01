import { groupClassOptions } from '../api/classService';

/**
 * Renders <optgroup> sections & programs separately for any <select> class dropdown.
 */
export default function ClassSelectOptions({ classes }) {
  const { sections, programs, other } = groupClassOptions(classes);

  return (
    <>
      {programs.length > 0 && (
        <optgroup label="Programs">
          {programs.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </optgroup>
      )}
      {sections.length > 0 && (
        <optgroup label="Sections">
          {sections.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </optgroup>
      )}
      {other.length > 0 && (
        <optgroup label="Other">
          {other.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </optgroup>
      )}
    </>
  );
}
