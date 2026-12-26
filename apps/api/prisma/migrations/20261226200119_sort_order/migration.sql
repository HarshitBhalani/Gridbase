-- Sorts text the way people expect: "item 2" before "item 10", and "apple" next to "Apple".
CREATE COLLATION "data"."natural" (provider = icu, locale = 'und-u-kn');
