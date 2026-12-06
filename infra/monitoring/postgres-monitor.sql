\getenv monitor_password POSTGRES_MONITOR_PASSWORD

BEGIN;
SELECT pg_advisory_xact_lock(hashtext('younity_monitor role setup'));
SELECT 'CREATE ROLE younity_monitor'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'younity_monitor')
\gexec

ALTER ROLE younity_monitor LOGIN PASSWORD :'monitor_password';
GRANT pg_monitor TO younity_monitor;
SELECT format('GRANT CONNECT ON DATABASE %I TO younity_monitor', current_database())
\gexec
COMMIT;
