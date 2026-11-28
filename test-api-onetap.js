'use strict';

const http = require('http');
const path = require('path');
const fs = require('fs');

process.env.NODE_ENV = 'development';
process.env.SESSION_SECRET = 'test_secret_for_onetap_verification';
process.env.ADMIN_PASSWORD_HASH = '$2b$10$tRM8v3g3p5q6WNQk35OnUefAWJHAdBTdBaCVUSlypvLYEov20FAmO'; // 'password'
process.env.DATABASE_URL = 'file:' + path.join(__dirname, 'test-api.sqlite');
delete process.env.DATABASE_AUTH_TOKEN;

try { fs.unlinkSync(path.join(__dirname, 'test-api.sqlite')); } catch (e) {}

const app = require('./server');
const db = require('./database');

const PORT = 3098;
let server;
let authCookie = '';

function request(options, body) {
    return new Promise((resolve, reject) => {
        const headers = { ...(options.headers || {}) };
        if (authCookie) {
            headers['Cookie'] = authCookie;
        }
        let payload = null;
        if (body) {
            payload = typeof body === 'string' ? body : JSON.stringify(body);
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = Buffer.byteLength(payload);
        }
        const req = http.request({
            hostname: '127.0.0.1',
            port: PORT,
            ...options,
            headers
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
        if (payload) req.write(payload);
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
    server = app.listen(PORT);
    await new Promise(r => setTimeout(r, 1000));

    try {
        console.log('\n=== 1. Login ===');
        const loginRes = await request({
            method: 'POST',
            path: '/api/auth/login'
        }, { username: 'admin', password: 'password' });
        assert('Login succeeded (200 OK)', loginRes.statusCode === 200);
        const sc = loginRes.headers['set-cookie'];
        assert('Session cookie received', Boolean(sc));
        authCookie = sc.map(c => c.split(';')[0]).join('; ');

        console.log('\n=== 2. Create Redirect with one_tap = false ===');
        const r1 = await request({
            method: 'POST',
            path: '/api/redirects'
        }, { alias: 'api-multi', destination_url: 'https://example.com/multi', one_tap: false });
        assert('Created api-multi (201 Created)', r1.statusCode === 201);
        const d1 = JSON.parse(r1.body);
        assert('api-multi one_tap is false', d1.redirect && d1.redirect.one_tap === false);

        console.log('\n=== 3. Create Redirect with one_tap = true ===');
        const r2 = await request({
            method: 'POST',
            path: '/api/redirects'
        }, { alias: 'api-onetap', destination_url: 'https://example.com/onetap', one_tap: true });
        assert('Created api-onetap (201 Created)', r2.statusCode === 201);
        const d2 = JSON.parse(r2.body);
        assert('api-onetap one_tap is true', d2.redirect && d2.redirect.one_tap === true);

        console.log('\n=== 4. Create Redirect with default one_tap (omitted) ===');
        const r3 = await request({
            method: 'POST',
            path: '/api/redirects'
        }, { alias: 'api-default', destination_url: 'https://example.com/default' });
        assert('Created api-default (201 Created)', r3.statusCode === 201);
        const d3 = JSON.parse(r3.body);
        assert('api-default one_tap defaults to true (backwards compatible)', d3.redirect && d3.redirect.one_tap === true);

        console.log('\n=== 5. GET /api/redirects list ===');
        const listRes = await request({
            method: 'GET',
            path: '/api/redirects'
        });
        assert('List returned (200 OK)', listRes.statusCode === 200);
        const list = JSON.parse(listRes.body);
        assert('Contains 3 redirects', list.length === 3);
        const multiItem = list.find(i => i.alias === 'api-multi');
        const onetapItem = list.find(i => i.alias === 'api-onetap');
        assert('api-multi has one_tap === false', multiItem && multiItem.one_tap === false);
        assert('api-onetap has one_tap === true', onetapItem && onetapItem.one_tap === true);

        console.log('\n=== 6. PATCH /api/redirects/:id toggle one_tap ===');
        // Toggle api-onetap to false
        const patchRes = await request({
            method: 'PATCH',
            path: `/api/redirects/${onetapItem.id}`
        }, { one_tap: false });
        assert('PATCH returned 200 OK', patchRes.statusCode === 200);

        const listRes2 = await request({
            method: 'GET',
            path: '/api/redirects'
        });
        const list2 = JSON.parse(listRes2.body);
        const updatedItem = list2.find(i => i.id === onetapItem.id);
        assert('onetapItem is now one_tap === false', updatedItem && updatedItem.one_tap === false);

        console.log('\n=== 7. DELETE /api/redirects/:id ===');
        const delRes = await request({
            method: 'DELETE',
            path: `/api/redirects/${updatedItem.id}`
        });
        assert('DELETE returned 200 OK', delRes.statusCode === 200);

    } finally {
        server.close();
        try { fs.unlinkSync(path.join(__dirname, 'test-api.sqlite')); } catch (e) {}
    }

    console.log(`\n──────────────────────────────────────────────────`);
    console.log(`API Results: ${passed} passed, ${failed} failed`);
    if (failed > 0) process.exit(1);
    else process.exit(0);
}

run().catch(err => {
    console.error('API Test execution failed:', err);
    process.exit(1);
});
