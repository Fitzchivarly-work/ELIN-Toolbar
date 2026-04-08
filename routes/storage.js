const express = require('express');
const fs = require('fs');
const path = require('path');

function storageKeyToFileName(key) {
    const normalized = String(key || '').trim();
    if (!normalized) return '';
    const encoded = Buffer.from(normalized, 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
    return `${encoded}.json`;
}

async function ensureDataDir(dirPath) {
    await fs.promises.mkdir(dirPath, { recursive: true });
}

async function saveCollection({ dirPath, key, collectionName, items, extraData }) {
    const fileName = storageKeyToFileName(key);
    if (!fileName) {
        return { ok: false, status: 400, body: { success: false, message: 'ungueltiger key.' } };
    }

    await ensureDataDir(dirPath);
    const filePath = path.join(dirPath, fileName);
    const payload = {
        key,
        updatedAt: new Date().toISOString(),
        [collectionName]: items
    };

    if (extraData && typeof extraData === 'object') {
        for (const [extraKey, extraValue] of Object.entries(extraData)) {
            payload[extraKey] = extraValue;
        }
    }

    await fs.promises.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { ok: true, body: { success: true, key, count: items.length } };
}

async function loadCollection({ dirPath, key, collectionName, extraKeys }) {
    const fileName = storageKeyToFileName(key);
    if (!fileName) {
        return { ok: false, status: 400, body: { success: false, message: 'ungueltiger key.' } };
    }

    await ensureDataDir(dirPath);
    const filePath = path.join(dirPath, fileName);
    if (!fs.existsSync(filePath)) {
        return { ok: true, body: { success: true, key, [collectionName]: [] } };
    }

    const raw = await fs.promises.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const items = Array.isArray(parsed && parsed[collectionName]) ? parsed[collectionName] : [];
    const body = { success: true, key, [collectionName]: items };

    if (Array.isArray(extraKeys)) {
        for (const extraKey of extraKeys) {
            if (!extraKey) continue;
            body[extraKey] = parsed && Object.prototype.hasOwnProperty.call(parsed, extraKey)
                ? parsed[extraKey]
                : undefined;
        }
    }

    return { ok: true, body };
}

module.exports = function createStorageRouter({ stampsDir, drawingsDir, getBuildInfo }) {
    const router = express.Router();

    router.post('/api/stamps/save', async (req, res) => {
        try {
            const key = String(req.body && req.body.key ? req.body.key : '').trim();
            const stamps = req.body && (req.body.stamps || req.body.payload);
            if (!key) return res.status(400).json({ success: false, message: 'key fehlt.' });
            if (!Array.isArray(stamps)) return res.status(400).json({ success: false, message: 'stamps muss ein Array sein.' });

            const drawingCounters = req.body && req.body.drawingCounters && typeof req.body.drawingCounters === 'object'
                ? req.body.drawingCounters
                : undefined;

            const result = await saveCollection({
                dirPath: stampsDir,
                key,
                collectionName: 'stamps',
                items: stamps,
                extraData: { drawingCounters }
            });
            if (!result.ok) return res.status(result.status).json(result.body);
            res.json(result.body);
        } catch (err) {
            res.status(500).json({ success: false, message: err.message });
        }
    });

    router.get('/api/stamps/load', async (req, res) => {
        try {
            const key = String(req.query && req.query.key ? req.query.key : '').trim();
            if (!key) return res.status(400).json({ success: false, message: 'key fehlt.' });

            const result = await loadCollection({
                dirPath: stampsDir,
                key,
                collectionName: 'stamps',
                extraKeys: ['drawingCounters']
            });
            if (!result.ok) return res.status(result.status).json(result.body);
            res.json(result.body);
        } catch (err) {
            res.status(500).json({ success: false, message: err.message });
        }
    });

    router.post('/api/drawings/save', async (req, res) => {
        try {
            const key = String(req.body && req.body.key ? req.body.key : '').trim();
            const drawings = req.body && (req.body.drawings || req.body.payload);
            if (!key) return res.status(400).json({ success: false, message: 'key fehlt.' });
            if (!Array.isArray(drawings)) return res.status(400).json({ success: false, message: 'drawings muss ein Array sein.' });

            const result = await saveCollection({
                dirPath: drawingsDir,
                key,
                collectionName: 'drawings',
                items: drawings
            });
            if (!result.ok) return res.status(result.status).json(result.body);
            res.json(result.body);
        } catch (err) {
            res.status(500).json({ success: false, message: err.message });
        }
    });

    router.get('/api/drawings/load', async (req, res) => {
        try {
            const key = String(req.query && req.query.key ? req.query.key : '').trim();
            if (!key) return res.status(400).json({ success: false, message: 'key fehlt.' });

            const result = await loadCollection({ dirPath: drawingsDir, key, collectionName: 'drawings' });
            if (!result.ok) return res.status(result.status).json(result.body);
            res.json(result.body);
        } catch (err) {
            res.status(500).json({ success: false, message: err.message });
        }
    });

    if (typeof getBuildInfo === 'function') {
        router.get('/api/debug/build', (req, res) => {
            res.json(getBuildInfo());
        });
    }

    return router;
};