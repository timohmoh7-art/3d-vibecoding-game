const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(__dirname));

const players = {};
const RESPAWN_TIME = 3000;
const MAX_HP = 100;
const DAMAGE = { fists: 10, ak47: 15, shotgun: 35, rpg: 60 };
const HIT_RADIUS = { fists: 2.5, ak47: 50, shotgun: 25, rpg: 40 };

io.on('connection', (socket) => {
    console.log('Connected:', socket.id);

    players[socket.id] = {
        id: socket.id,
        name: 'Player',
        x: 0, y: 1.7, z: 5,
        yaw: 0, pitch: 0,
        weapon: 'fists',
        running: false,
        onGround: true,
        hp: MAX_HP,
        dead: false
    };

    socket.emit('currentPlayers', players);
    socket.broadcast.emit('newPlayer', players[socket.id]);

    socket.on('playerUpdate', (data) => {
        const p = players[socket.id];
        if (!p || p.dead) return;
        if (data.name) p.name = data.name;
        if (data.x !== undefined) p.x = data.x;
        if (data.y !== undefined) p.y = data.y;
        if (data.z !== undefined) p.z = data.z;
        if (data.yaw !== undefined) p.yaw = data.yaw;
        if (data.pitch !== undefined) p.pitch = data.pitch;
        if (data.weapon !== undefined) p.weapon = data.weapon;
        if (data.running !== undefined) p.running = data.running;
        if (data.onGround !== undefined) p.onGround = data.onGround;

        socket.broadcast.emit('playerUpdated', { ...p });
    });

    socket.on('playerShoot', (data) => {
        const shooter = players[socket.id];
        if (!shooter || shooter.dead) return;

        const w = data.weapon || 'fists';
        const damage = DAMAGE[w] || 10;
        const hitRadius = HIT_RADIUS[w] || 2.5;

        const dir = data.dir || { x: 0, y: 0, z: -1 };
        const origin = { x: shooter.x, y: shooter.y - 0.85, z: shooter.z };

        let bestTarget = null;
        let bestDist = Infinity;

        for (const id in players) {
            if (id === socket.id) continue;
            const target = players[id];
            if (target.dead) continue;

            const tx = target.x - origin.x;
            const ty = target.y - origin.y;
            const tz = target.z - origin.z;

            const proj = tx * dir.x + ty * dir.y + tz * dir.z;
            if (proj <= 0 || proj > hitRadius) continue;

            const px = tx - dir.x * proj;
            const py = ty - dir.y * proj;
            const pz = tz - dir.z * proj;
            const perpDist = Math.sqrt(px*px + py*py + pz*pz);

            const allowedPerp = w === 'shotgun' ? 2.5 : (w === 'rpg' ? 3.0 : 1.2);
            if (perpDist < allowedPerp && proj < bestDist) {
                bestDist = proj;
                bestTarget = target;
            }
        }

        io.emit('playerShot', { id: socket.id, weapon: w, dir: data.dir, endPoint: data.endPoint });

        if (bestTarget) {
            bestTarget.hp -= damage;
            if (bestTarget.hp <= 0) {
                bestTarget.hp = 0;
                bestTarget.dead = true;
                io.emit('playerKilled', { victim: bestTarget.id, killer: socket.id, killerName: shooter.name });
                setTimeout(() => {
                    if (players[bestTarget.id]) {
                        players[bestTarget.id].hp = MAX_HP;
                        players[bestTarget.id].dead = false;
                        players[bestTarget.id].x = (Math.random() - 0.5) * 40;
                        players[bestTarget.id].z = (Math.random() - 0.5) * 40;
                        players[bestTarget.id].y = 1.7;
                        io.emit('playerRespawn', players[bestTarget.id]);
                    }
                }, RESPAWN_TIME);
            }
            io.emit('playerDamaged', { id: bestTarget.id, hp: bestTarget.hp, damage, by: socket.id });
        }
    });

    socket.on('disconnect', () => {
        delete players[socket.id];
        io.emit('playerDisconnected', socket.id);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
