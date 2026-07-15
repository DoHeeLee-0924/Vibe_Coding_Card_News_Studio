const fs = require('node:fs');
const path = require('node:path');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  const values = {};
  let content;
  try {
    content = fs.readFileSync(envPath, 'utf-8');
  } catch {
    return values;
  }
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    values[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return values;
}

const fileEnv = loadEnvFile();

// In-app settings (e.g. a Replicate token pasted into the UI) live in userData so they
// survive restarts and don't require the user to hand-edit .env. Kept separate from .env.
function settingsPath() {
  try {
    const { app } = require('electron');
    return path.join(app.getPath('userData'), 'settings.json');
  } catch {
    return null;
  }
}

function loadSettings() {
  const p = settingsPath();
  if (!p) return {};
  try {
    return JSON.parse(fs.readFileSync(p, 'utf-8')) || {};
  } catch {
    return {};
  }
}

function set(key, value) {
  const p = settingsPath();
  if (!p) return;
  const next = { ...loadSettings(), [key]: value };
  try {
    fs.writeFileSync(p, JSON.stringify(next, null, 2), 'utf-8');
  } catch {
    // best-effort; ignore write failures
  }
}

// Priority: explicit env var > in-app setting (pasted in UI) > .env file.
function get(key) {
  if (process.env[key] != null && process.env[key] !== '') return process.env[key];
  const settings = loadSettings();
  if (settings[key] != null && settings[key] !== '') return settings[key];
  return fileEnv[key];
}

module.exports = { get, set };
