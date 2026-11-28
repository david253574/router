#!/bin/bash
export REDIRECT_BASE_DOMAIN=localhost
export NODE_ENV=development
export SESSION_SECRET=test
export DATABASE_URL="file:./test-db.sqlite"

rm -f test-db.sqlite
sqlite3 test-db.sqlite "CREATE TABLE redirects (alias TEXT PRIMARY KEY, destination_url TEXT, active INTEGER DEFAULT 1, expires_at DATETIME);"
sqlite3 test-db.sqlite "CREATE TABLE alias_sessions (alias TEXT, session_token TEXT, client_sig TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP);"
sqlite3 test-db.sqlite "INSERT INTO redirects (alias, destination_url, active) VALUES ('nn', 'http://logistics-iota-seven.vercel.app/', 1);"

node server.js > server.log 2>&1 &
PID=$!
sleep 4   
  


echo "--- CURL / ---"
curl -v -c cookies.txt -H "Host: nn.localhost" -H "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" -H "Accept-Language: en-US,en;q=0.9" -H "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8" -H "sec-ch-ua: \"Not_A Brand\";v=\"8\", \"Chromium\";v=\"120\", \"Google Chrome\";v=\"120\"" http://localhost:3000/

echo -e "\n--- CURL /style.css ---"
curl -v -b cookies.txt -H "Host: nn.localhost" -H "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" -H "Accept-Language: en-US,en;q=0.9" -H "Accept: text/css,*/*;q=0.1" -H "sec-ch-ua: \"Not_A Brand\";v=\"8\", \"Chromium\";v=\"120\", \"Google Chrome\";v=\"120\"" http://localhost:3000/style.css


kill $PID
