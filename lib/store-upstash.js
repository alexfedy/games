"use strict";

/*
 * Minimal Upstash Redis REST store. No dependencies, so the Vercel function
 * stays a single small bundle. Upstash is provisioned from the Vercel
 * Marketplace and sets one of the env var pairs below.
 */

var URL_KEYS = [
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_KV_REST_API_URL",
  "KV_REST_API_URL",
];
var TOKEN_KEYS = [
  "UPSTASH_REDIS_REST_TOKEN",
  "UPSTASH_REDIS_KV_REST_API_TOKEN",
  "KV_REST_API_TOKEN",
];

function pick(env, keys) {
  for (var i = 0; i < keys.length; i++) {
    if (env[keys[i]]) return env[keys[i]];
  }
  return null;
}

function createUpstashStore(env) {
  env = env || {};
  var url = pick(env, URL_KEYS);
  var token = pick(env, TOKEN_KEYS);
  if (!url || !token) return null;

  url = String(url).replace(/\/+$/, "");

  async function command(args) {
    var res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      cache: "no-store",
    });
    var data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }
    if (!res.ok || !data || data.error) {
      var failure = new Error(
        data && data.error ? data.error : "redis-" + res.status
      );
      failure.status = res.status;
      throw failure;
    }
    return data.result;
  }

  return {
    async get(key) {
      var value = await command(["GET", key]);
      return value == null ? null : value;
    },
    async set(key, value, ttlSeconds) {
      if (ttlSeconds) {
        return command(["SET", key, value, "EX", String(ttlSeconds)]);
      }
      return command(["SET", key, value]);
    },
    async del(key) {
      return command(["DEL", key]);
    },
    async setNX(key, value, ttlMs) {
      var result = await command(["SET", key, value, "NX", "PX", String(ttlMs)]);
      return result === "OK";
    },
  };
}

module.exports = {
  createUpstashStore: createUpstashStore,
};