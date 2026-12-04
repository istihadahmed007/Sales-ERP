-- Initialize extensions on default database
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "citext";

-- Create isolated test database if it does not already exist
SELECT 'CREATE DATABASE salesflow_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'salesflow_test')\gexec

\connect salesflow_test
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "citext";
