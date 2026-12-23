-- Restore the isolated loopback database to its default.
UPDATE site_switch SET commission_enabled = 0 WHERE id = 1;
