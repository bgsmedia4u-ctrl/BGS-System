-- Sample seed script for BGS PU College Sidlaghatta (Fake/Placeholder Data Only)
-- Use this file for local development or testing. Real student rosters belong in
-- database/private-seeds/ (gitignored).

INSERT INTO public.students (name, roll_number, stream, year, class, parent_name, parent_phone) VALUES
('Aarav Sharma', 1, 'Science', '1st Year', 'Class A', NULL, NULL),
('Diya Nair', 2, 'Science', '1st Year', 'Class A', NULL, NULL),
('Kabir Verma', 1, 'Science', '1st Year', 'FTB - 1', NULL, NULL),
('Meera Rao', 2, 'Science', '1st Year', 'FTB - 1', NULL, NULL),
('Rohan Kulkarni', 1, 'Commerce', '1st Year', 'Class A', NULL, NULL),
('Sanya Deshmukh', 2, 'Commerce', '1st Year', 'Class A', NULL, NULL)
ON CONFLICT (stream, year, class, roll_number)
DO UPDATE SET
  name = EXCLUDED.name,
  parent_name = COALESCE(EXCLUDED.parent_name, public.students.parent_name),
  parent_phone = COALESCE(EXCLUDED.parent_phone, public.students.parent_phone);
