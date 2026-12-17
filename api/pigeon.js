"use strict";

var room = require("../lib/pigeon-room.js");
var upstash = require("../lib/store-upstash.js");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "GET") {
    res.status(200).end(JSON.stringify({ ok: true, service: "pigeon-rooms" }));
    return;
  }
  if (req.method !== "POST") {
    res.status(405).end(
      JSON.stringify({ error: "method", message: "Use POST for the table." })
    );
    return;
  }

  try {
    var store = upstash.createUpstashStore(process.env);
    if (!store) {
      res.status(503).end(
        JSON.stringify({
          error: "no-store",
          message: "Online play isn't configured yet.",
        })
      );
      return;
    }

    var body = req.body;
    if (typeof body === "string") {
      try {
        body = JSON.parse(body || "{}");
      } catch (err) {
        body = {};
      }
    }
    if (!body || typeof body !== "object") body = {};

    var service = room.createService(store);
    var out = await service.handle(body);
    res.status(out.status).end(JSON.stringify(out.body));
  } catch (err) {
    if (err && err.busy) {
      res.status(503).end(
        JSON.stringify({ error: "busy", message: "The table is busy. Try again." })
      );
      return;
    }
    res.status(500).end(
      JSON.stringify({
        error: "server",
        message: "Something went wrong at the table.",
      })
    );
  }
};