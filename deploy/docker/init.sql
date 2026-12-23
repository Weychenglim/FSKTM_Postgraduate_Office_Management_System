\getenv portal_password PORTAL_DB_PASSWORD
CREATE ROLE portal LOGIN PASSWORD :'portal_password';
CREATE DATABASE portal OWNER portal;
