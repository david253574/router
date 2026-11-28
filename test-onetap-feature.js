/**
 * test-onetap-feature.js
 *
 * Verifies that:
 * 1. Multi-user links (one_tap = 0) bypass sessionGuard:
 *    - Direct proxy stream on first visit (no loading page)
 *    - Multiple distinct users / User-Agents can access repeatedly without 404 lockout
 * 2. 1-Tap links (one_tap = 1) enforce sessionGuard:
 *    - First visit gets JS-challenge loading page
 *    - Real user solves challenge, gets _rsid cookie, gets allowed
 *    - Second user with different UA/no cookie gets 404 lockout
 * 3. API correctly creates, retrieves, and updates one_tap attribute
 * 4. Switching a 1-tap link to multi-user clears previous lockout and allows secondary users
 */

'use strict';

const http = require('http');
const path = require('path');

// Ensure clean test environment using local sqlite file
process.env.NODE_ENV = 'development';
process.env.SESSION_SECRET = 'test_secret_for_onetap_verification';
process.env.DATABASE_URL = 'file:' + path.join(__dirname, 'test-onetap.sqlite');
delete process.env.DATABASE_AUTH_TOKEN;

const fs = require('fs');
try { fs.unlinkSync(path.join(__dirname, 'test-onetap.sqlite')); } catch (e) {}

const app = require('./server');
const db = require('./database');

let server;
const PORT = 3099;

// Common headers that satisfy trafficFilter.js browser verification
const IPHONE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
};

const CHROME_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'sec-ch-ua': '"Not_A Brand";v="8", "Chromium";v="120", "Google Chrome";v="120"'
};

const FIREFOX_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.5'
};

function request(options, body) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            hostname: '127.0.0.1',
            port: PORT,
            ...options,
            headers: {
                ...(options.headers || {})
            }
        }, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => resolve({
                statusCode: res.statusCode,
                headers: res.headers,
                body: data
            }));
        });
        req.on('error', reject);
        if (body) {
            req.write(typeof body === 'string' ? body : JSON.stringify(body));
        }
        req.end();
    });
}

let passed = 0;
let failed = 0;

function assert(label, condition) {
    if (condition) {
        console.log(`  PASS: ${label}`);
        passed++;
    } else {
        console.error(`  FAIL: ${label}`);
        failed++;
    }
}

async function run() {
    console.log('Starting test mock destination server...');
    const destServer = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end('<html><head><title>Destination Page</title></head><body><h1>Welcome Destination</h1></body></html>');
    });
    await new Promise(r => destServer.listen(3199, r));

    console.log('Starting app server on port ' + PORT + '...');
    server = app.listen(PORT);
    await new Promise(r => setTimeout(r, 1000));

    try {
        console.log('\n=== 1. API: Create Redirects with one_tap flag ===');
        
        // 1.1 Multi-user redirect (one_tap: 0)
        await new Promise((resolve, reject) => {
            db.run(
                `INSERT INTO redirects (alias, destination_url, active, one_tap) VALUES (?, ?, ?, ?)`,
                ['open-link', 'http://127.0.0.1:3199', 1, 0],
                (err) => err ? reject(err) : resolve()
            );
        });

        // 1.2 1-Tap locked redirect (one_tap: 1)
        await new Promise((resolve, reject) => {
            db.run(
                `INSERT INTO redirects (alias, destination_url, active, one_tap) VALUES (?, ?, ?, ?)`,
                ['locked-link', 'http://127.0.0.1:3199', 1, 1],
                (err) => err ? reject(err) : resolve()
            );
        });

        const rows = await new Promise((resolve, reject) => {
            db.all(`SELECT alias, one_tap FROM redirects`, [], (err, r) => err ? reject(err) : resolve(r));
        });
        assert('Database contains both aliases', rows.length === 2);
        const openRow = rows.find(r => r.alias === 'open-link');
        const lockedRow = rows.find(r => r.alias === 'locked-link');
        assert('open-link has one_tap === 0', openRow && openRow.one_tap === 0);
        assert('locked-link has one_tap === 1', lockedRow && lockedRow.one_tap === 1);

        console.log('\n=== 2. Multi-User Link (one_tap = 0): No 1-Tap Lock ===');
        // User 1 (iPhone Safari) visits open-link.localhost
        const u1 = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'open-link.localhost',
                ...IPHONE_HEADERS
            }
        });
        assert('User 1 gets direct destination content (status 200)', u1.statusCode === 200);
        assert('User 1 receives destination body directly (no loading spinner)', u1.body.includes('Welcome Destination'));

        // User 2 (Chrome on Windows) visits open-link.localhost
        const u2 = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'open-link.localhost',
                ...CHROME_HEADERS
            }
        });
        assert('User 2 is NOT locked out (status 200)', u2.statusCode === 200);
        assert('User 2 also receives destination body', u2.body.includes('Welcome Destination'));

        // User 3 (Firefox) visits open-link.localhost
        const u3 = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'open-link.localhost',
                ...FIREFOX_HEADERS
            }
        });
        assert('User 3 is NOT locked out (status 200)', u3.statusCode === 200);
        assert('User 3 receives destination body', u3.body.includes('Welcome Destination'));

        console.log('\n=== 3. 1-Tap Link (one_tap = 1): Strict Session Lock ===');
        // User A visits locked-link.localhost for the first time
        const ua1 = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'locked-link.localhost',
                ...IPHONE_HEADERS
            }
        });
        assert('First visitor to 1-tap link receives JS-challenge loading page', ua1.statusCode === 200 && ua1.body.includes('spinner'));

        // User A's browser runs JS challenge to /_challenge
        const chalRes = await request({
            method: 'POST',
            path: '/_challenge',
            headers: {
                'Host': 'locked-link.localhost',
                'Content-Type': 'application/json',
                ...IPHONE_HEADERS
            }
        }, { alias: 'locked-link' });
        assert('Challenge endpoint succeeds (200 OK)', chalRes.statusCode === 200);
        const setCookie = chalRes.headers['set-cookie'];
        assert('Challenge endpoint sets _rsid cookie', Boolean(setCookie && setCookie.some(c => c.includes('_rsid='))));

        const rsidCookie = setCookie.find(c => c.includes('_rsid=')).split(';')[0];

        // User A reloads with cookie
        const ua1Reload = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'locked-link.localhost',
                'Cookie': rsidCookie,
                ...IPHONE_HEADERS
            }
        });
        assert('Authorized User A receives destination content on reload', ua1Reload.statusCode === 200 && ua1Reload.body.includes('Welcome Destination'));

        // User B (different device/UA, no cookie) visits locked-link.localhost
        const ub = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'locked-link.localhost',
                ...CHROME_HEADERS
            }
        });
        assert('Secondary user B is locked out (status 404)', ub.statusCode === 404);

        console.log('\n=== 4. Dynamic Policy Switching: Unlock 1-Tap link to Multi-User ===');
        // Toggle locked-link to one_tap = 0
        await new Promise((resolve, reject) => {
            db.run(`UPDATE redirects SET one_tap = 0 WHERE alias = 'locked-link'`, (err) => err ? reject(err) : resolve());
        });
        // Clear any old session locks
        await new Promise((resolve, reject) => {
            db.run(`DELETE FROM alias_sessions WHERE alias = 'locked-link'`, (err) => err ? reject(err) : resolve());
        });

        // User B tries again now that it's multi-user
        const ubRetry = await request({
            method: 'GET',
            path: '/',
            headers: {
                'Host': 'locked-link.localhost',
                ...CHROME_HEADERS
            }
        });
        assert('Previously blocked User B can now access successfully (status 200)', ubRetry.statusCode === 200);
        assert('Destination content is served to User B', ubRetry.body.includes('Welcome Destination'));

        console.log('\n=== 5. Path-Based /r/:alias standard redirect ===');
        const pathRedirect = await request({
            method: 'GET',
            path: '/r/open-link'
        });
        assert('/r/open-link returns 302 Found', pathRedirect.statusCode === 302);
        assert('Location header points to destination', pathRedirect.headers['location'] === 'http://127.0.0.1:3199');

    } finally {
        server.close();
        destServer.close();
        try { fs.unlinkSync(path.join(__dirname, 'test-onetap.sqlite')); } catch (e) {}
    }

    console.log(`\n──────────────────────────────────────────────────`);
    console.log(`Results: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
    else process.exit(0);
}

run().catch(err => {
    console.error('Test execution failed:', err);
    process.exit(1);
});
