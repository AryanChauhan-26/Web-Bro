"use strict";

const DAILY_FREE_CREDITS = 10;

function utcDateKey(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error("Invalid credit date.");
  return date.toISOString().slice(0, 10);
}

function normalizeBalance(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function claimDailyFreeCredits(account, now) {
  const dateKey = utcDateKey(now);
  const balance = normalizeBalance(account.freeCredits);
  if (account.lastFreeCreditDate === dateKey) {
    return {
      balance,
      claimed: false,
      claimedToday: 10,
      nextClaimDate: dateKey
    };
  }
  return {
    balance: balance + DAILY_FREE_CREDITS,
    claimed: true,
    claimedToday: DAILY_FREE_CREDITS,
    nextClaimDate: dateKey
  };
}

module.exports = {
  DAILY_FREE_CREDITS,
  claimDailyFreeCredits,
  utcDateKey
};
