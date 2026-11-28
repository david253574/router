const http = require('http');
const { execSync } = require('child_process');

process.env.REDIRECT_BASE_DOMAIN = 'localhost';
process.env.NODE_ENV = 'development';
process.env.SESSION_SECRET = 'test';
process.env.DATABASE_URL = 'file:./test-db.sqlite';

execSync('rm -f test-db.sqlite');

const app = require('./server');

const db = require('./database');

setTimeout(() => {
    db.run("INSERT INTO redirects (alias, destination_url, active) VALUES ('nn', 'http://logistics-iota-seven.vercel.app/', 1)", [], (err) => {
        if (err) console.error(err);
        
        // Start server
        const server = app.listen(3001, async () => {
            console.log('Server listening on 3001');
            try {
                // Request 1
                console.log('--- GET / ---');
                const res1 = await fetch('http://127.0.0.1:3001/', {
                    headers: { 'Host': 'nn.localhost', 'User-Agent': 'curl/7.68.0' }
                });
                console.log('Status:', res1.status);
                const cookies = res1.headers.get('set-cookie');
                console.log('Set-Cookie:', cookies);
                
                const htmlText = await res1.text();
                console.log('HTML preview:', htmlText.slice(0, 100));
                
                let rsidCookie = '';
                if (cookies) {
                    const match = cookies.match(/_rsid=([^;]+)/);
                    if (match) rsidCookie = `_rsid=${match[1]}`;
                }
                
                // Request 2 (CSS)
                console.log('--- GET /style.css ---');
                const res2 = await fetch('http://127.0.0.1:3001/style.css', {
                    headers: { 'Host': 'nn.localhost', 'User-Agent': 'curl/7.68.0', 'Cookie': rsidCookie }
                });
                console.log('Status:', res2.status);
                console.log('Content-Type:', res2.headers.get('content-type'));
                const cssText = await res2.text();
                console.log('CSS bytes:', cssText.length);
                console.log('CSS preview:', cssText.slice(0, 100));

            } catch (e) {
                console.error(e);
            }
            server.close();
            process.exit(0);
        });
    });
}, 1000);
