-- How the SET and SEF averages are divided (Enhanced IG of JC No. 3, Sections 9 and 10): by the terms with ratings
-- (NULL), or by a fixed 6 semesters or 9 trimestral terms, as for newly appointed faculty.
ALTER TABLE user_profiles ADD COLUMN jc_rating_terms INTEGER;
