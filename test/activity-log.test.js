"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ActivityLog = require("../activity-log");

test("initializes a private Excel workbook and records only account activity fields", function (t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "webbro-activity-"));
  t.after(function () { fs.rmSync(directory, { recursive: true, force: true }); });

  ActivityLog.initialize(directory);
  ActivityLog.record(directory, {
    event: "login",
    timestamp: "2026-12-13T10:00:00.000Z",
    name: "Ada Lovelace",
    email: "ada@example.com",
    password: "must-not-be-saved"
  });

  const records = JSON.parse(fs.readFileSync(path.join(directory, "activity.json"), "utf8"));
  assert.deepEqual(records, [{
    event: "login",
    timestamp: "2026-12-13T10:00:00.000Z",
    name: "Ada Lovelace",
    email: "ada@example.com"
  }]);

  const workbook = fs.readFileSync(path.join(directory, "activity.xlsx"));
  assert.equal(workbook.readUInt32LE(0), 0x04034b50);
  assert.equal(fs.statSync(directory).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(directory, "activity.xlsx")).mode & 0o777, 0o600);
});

test("rejects activity events outside the login/logout scope", function (t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "webbro-activity-"));
  t.after(function () { fs.rmSync(directory, { recursive: true, force: true }); });
  ActivityLog.initialize(directory);

  assert.throws(function () {
    ActivityLog.record(directory, {
      event: "search",
      timestamp: "2026-12-13T10:00:00.000Z",
      name: "Ada Lovelace",
      email: "ada@example.com"
    });
  }, /invalid record/);
});
