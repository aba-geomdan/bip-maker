import React, { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";

// ============================================
// 도메인 가드 (무단 배포 방지)
// ============================================
(function domainGuard() {
  try {
    var host = window.location.hostname;
    var allowed = (
      host === "aba-geomdan.github.io" ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "" ||
      /\.local$/.test(host)
    );
    if (!allowed) {
      document.documentElement.innerHTML =
        '<div style="display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#FFF0F3;color:#D4728A;font-family:sans-serif;text-align:center;line-height:1.8;">' +
        "<div><h1>접근할 수 없는 페이지</h1><p>검단ABA언어행동연구소의 지적재산입니다.</p></div>" +
        "</div>";
      throw new Error("Unauthorized host");
    }
  } catch (e) {
    if (e && e.message === "Unauthorized host") throw e;
  }
})();

// 아이폰·아이패드: 입력칸 글자가 16px보다 작으면 누를 때마다 화면이 확대되므로, 터치 기기에서만 16px로 맞춘다
if (typeof document !== "undefined" && !document.getElementById("bip-touch-input-fix")) {
  try {
    const st = document.createElement("style");
    st.id = "bip-touch-input-fix";
    st.textContent = "@media (hover: none) and (pointer: coarse) { input, textarea, select { font-size: 16px !important; } }";
    document.head.appendChild(st);
  } catch (e) {}
}

const SUPABASE_URL = "https://vdubgrxwijydwfabwpnk.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZkdWJncnh3aWp5ZHdmYWJ3cG5rIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE2MDk1ODgsImV4cCI6MjA5NzE4NTU4OH0.nqNO3vany3M6fzmG5BG6QVdvi8BW2UbhTDhxNnwvA88";
const _sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ═══════════════════════════════════════════════════════════════
// A방식 인증 인프라 (SCERTS v2 패턴 이식)
// ═══════════════════════════════════════════════════════════════

// Auth 세션 관리 (Supabase Auth)
// =====================================================================
const AUTH_SESSION_KEY = 'sb-auth-session';

function getStoredSession() {
  try {
    const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    // 만료 확인 (5분 여유)
    if (s.expires_at && s.expires_at * 1000 < Date.now() + 5 * 60 * 1000) {
      return null; // 만료됨 (refresh 필요)
    }
    return s;
  } catch (e) { return null; }
}

function saveSession(session) {
  try {
    if (session) sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(AUTH_SESSION_KEY);
    // 과거 localStorage에 남아있던 자동로그인 흔적 제거 (보안)
    localStorage.removeItem(AUTH_SESSION_KEY);
  } catch (e) {}
}

async function refreshSession(refreshToken) {
  try {
    const r = await fetchWithTimeout(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
      body: JSON.stringify({ refresh_token: refreshToken }),
    }, 20000);
    if (!r.ok) return null;
    const data = await r.json();
    if (data.access_token) {
      saveSession(data);
      return data;
    }
    return null;
  } catch (e) { return null; }
}

async function getValidAccessToken() {
  let session = getStoredSession();
  if (session?.access_token) return session.access_token;
  // 만료됐거나 없음: refresh 시도
  const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
  if (raw) {
    try {
      const old = JSON.parse(raw);
      if (old.refresh_token) {
        const refreshed = await refreshSession(old.refresh_token);
        if (refreshed?.access_token) return refreshed.access_token;
      }
    } catch (e) {}
  }
  return null;
}

// 인증 헤더 (Auth 세션의 access_token 사용)
async function authHeaders() {
  const token = await getValidAccessToken();
  return {
    'apikey': SUPABASE_ANON_KEY,
    'Authorization': token ? `Bearer ${token}` : `Bearer ${SUPABASE_ANON_KEY}`,
    'Content-Type': 'application/json',
  };
}

// =====================================================================
// Auth API 함수들
// =====================================================================
async function signInWithPassword(email, password) {
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'apikey': SUPABASE_ANON_KEY },
      body: JSON.stringify({ email, password }),
    });
    const data = await r.json();
    if (!r.ok) {
      return { error: data.error_description || data.msg || data.error || '로그인 실패' };
    }
    saveSession(data);
    return { session: data, user: data.user };
  } catch (e) {
    return { error: '네트워크 오류: ' + e.message };
  }
}

async function signOut() {
  try {
    const token = await getValidAccessToken();
    if (token) {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
      });
    }
  } catch (e) {}
  saveSession(null);
}

async function getCurrentUser() {
  try {
    const token = await getValidAccessToken();
    if (!token) return null;
    const r = await fetchWithTimeout(`${SUPABASE_URL}/auth/v1/user`, {
      headers: { 'apikey': SUPABASE_ANON_KEY, 'Authorization': `Bearer ${token}` },
    }, 20000);
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

// 관리자용: 새 유저 만들기 (Edge Function 호출)
async function adminCreateUser(email, password, displayName) {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create',
        email,
        password,
        display_name: displayName || email.split('@')[0],
      }),
    });
    const data = await r.json();
    if (!r.ok) return { error: data.error || '계정 생성 실패' };
    return { user: data.user };
  } catch (e) { return { error: '네트워크 오류: ' + e.message }; }
}

async function adminDeleteUser(userId) {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'delete', user_id: userId }),
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      return { error: data.error || '삭제 실패' };
    }
    return { ok: true };
  } catch (e) { return { error: '네트워크 오류: ' + e.message }; }
}

async function adminUpdateUserPassword(userId, newPassword) {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'update_password', user_id: userId, password: newPassword }),
    });
    const data = await r.json();
    if (!r.ok) return { error: data.error || '비번 변경 실패' };
    return { ok: true };
  } catch (e) { return { error: '네트워크 오류: ' + e.message }; }
}

// 관리자용: 전체 유저 목록 (RPC)
async function adminListUsers() {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_list_users`, {
      method: 'POST',
      headers,
      body: '{}',
    });
    if (!r.ok) return [];
    return await r.json();
  } catch (e) { return []; }
}

async function adminGetUserData(userId) {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_get_user_data_bip`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ target_user_id: userId }),
    });
    if (!r.ok) return [];
    return await r.json();
  } catch (e) { return []; }
}

// =====================================================================
// 데이터 저장/조회 (bip_data 테이블 — RLS로 본인 데이터만 접근)
// =====================================================================
async function dataGet(key) {
  try {
    const headers = await authHeaders();
    const user = await getCurrentUser();
    if (!user?.id) return null;
    const url = `${SUPABASE_URL}/rest/v1/bip_data?user_id=eq.${user.id}&key=eq.${encodeURIComponent(key)}&select=key,value`;
    const r = await fetch(url, { headers });
    if (!r.ok) return null;
    const rows = await r.json();
    if (rows && rows.length > 0) {
      return { key: rows[0].key, value: rows[0].value };
    }
    return null;
  } catch (e) { return null; }
}

async function dataSet(key, value) {
  try {
    const headers = await authHeaders();
    const user = await getCurrentUser();
    if (!user?.id) return null;
    const r = await fetch(`${SUPABASE_URL}/rest/v1/bip_data`, {
      method: 'POST',
      headers: { ...headers, 'Prefer': 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({
        user_id: user.id,
        key,
        value,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!r.ok) return null;
    return { key, value };
  } catch (e) { return null; }
}

// =====================================================================
// ★ 케이스 저장 안전판
//  - 불러오기 실패와 "케이스 0개"를 구별한다 (실패하면 저장하지 않음).
//  - 저장할 때 "내가 마지막으로 본 서버 내용"과 같을 때만 덮어쓴다.
//    다른 기기가 먼저 저장했으면, 서버 내용과 이 기기 내용을 합친 뒤 저장한다.
// =====================================================================
// 응답이 오지 않으면 일정 시간 뒤 실패로 처리 (영원히 "저장 중"에 머물지 않게)
async function fetchWithTimeout(url, opts, ms) {
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try { return await fetch(url, ctrl ? { ...opts, signal: ctrl.signal } : opts); }
  finally { if (timer) clearTimeout(timer); }
}

async function casesLoad(expectUid) {
  try {
    const headers = await authHeaders();
    const user = await getCurrentUser();
    if (!user?.id) return { ok: false };
    if (expectUid && user.id !== expectUid) return { ok: false, wrongUser: true };
    const r = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/bip_data?user_id=eq.${user.id}&key=eq.cases&select=value,updated_at`, { headers, cache: "no-store" }, 30000);
    if (!r.ok) return { ok: false };
    const rows = await r.json();
    if (!Array.isArray(rows)) return { ok: false };
    if (rows.length === 0) return { ok: true, list: [], stamp: null };
    let list = [];
    try {
      const v = rows[0].value;
      list = (typeof v === "string" ? JSON.parse(v) : v) || [];
      if (!Array.isArray(list)) return { ok: false, broken: true };
    } catch (e) { return { ok: false, broken: true }; }
    return { ok: true, list, stamp: rows[0].updated_at || null };
  } catch (e) { return { ok: false }; }
}

async function casesSave(list, stamp, expectUid) {
  try {
    const headers = await authHeaders();
    const user = await getCurrentUser();
    if (!user?.id) return { ok: false };
    // 로그인한 사람이 바뀌었으면 절대 저장하지 않는다 (로그아웃 직후·계정 전환 시 보호)
    if (!expectUid || user.id !== expectUid) return { ok: false, wrongUser: true };
    const value = JSON.stringify(list);
    const now = new Date().toISOString();
    if (stamp) {
      // 서버 내용이 내가 본 그대로일 때만 바꾼다
      const r = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/bip_data?user_id=eq.${user.id}&key=eq.cases&updated_at=eq.${encodeURIComponent(stamp)}&select=updated_at`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ value, updated_at: now }),
      }, 60000);
      if (!r.ok) return { ok: false };
      const rows = await r.json();
      if (!Array.isArray(rows) || rows.length === 0) return { ok: false, conflict: true };
      return { ok: true, stamp: rows[0].updated_at || now };
    }
    // 처음 저장: 새로 만든다 (이미 있으면 다른 기기가 먼저 만든 것)
    const r = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/bip_data?select=updated_at`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({ user_id: user.id, key: "cases", value, updated_at: now }),
    }, 60000);
    if (r.status === 409) return { ok: false, conflict: true };
    if (!r.ok) return { ok: false };
    const rows = await r.json();
    return { ok: true, stamp: (Array.isArray(rows) && rows[0] && rows[0].updated_at) || now };
  } catch (e) { return { ok: false }; }
}

// 세 갈래 합치기: base(마지막으로 맞춘 서버 내용) · local(이 기기) · server(지금 서버)
function _stableStr(x) {
  if (x === undefined) return "u";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return "[" + x.map(_stableStr).join(",") + "]";
  return "{" + Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + _stableStr(x[k])).join(",") + "}";
}
// 항목 순서가 달라도 내용이 같으면 같다고 본다
function _sameJSON(a, b) {
  if (a === b) return true;
  try { if (JSON.stringify(a) === JSON.stringify(b)) return true; return _stableStr(a) === _stableStr(b); } catch (e) { return false; }
}
function _mapById(arr) { const m = new Map(); (arr || []).forEach((x) => { if (x && x.id != null) m.set(String(x.id), x); }); return m; }
function _mergeById(base, local, server, mergeItem) {
  const B = _mapById(base), L = _mapById(local), S = _mapById(server);
  const out = [];
  // 다른 기기에서 새로 생긴 것
  (server || []).forEach((s) => { const k = String(s.id); if (!B.has(k) && !L.has(k)) out.push(s); });
  (local || []).forEach((l) => {
    const k = String(l.id); const b = B.get(k), s = S.get(k);
    if (!b) { out.push(s ? mergeItem(null, l, s) : l); return; }   // 이 기기에서 새로 생긴 것
    if (!s) { if (!_sameJSON(b, l)) out.push(l); return; }          // 다른 기기에서 지운 것 (이 기기에서 고쳤으면 살림)
    out.push(mergeItem(b, l, s));
  });
  // 이 기기에서 지운 것 중, 다른 기기에서 고친 것은 살림
  (server || []).forEach((s) => { const k = String(s.id); if (B.has(k) && !L.has(k) && !_sameJSON(B.get(k), s)) out.push(s); });
  return out;
}
const _pickItem = (b, l, s) => (b && _sameJSON(l, b) ? s : l);
// 케이스는 항목(이름·목표행동·편집본·AI 결과 등)마다 따로 합친다.
// 한쪽만 바꾼 항목은 그쪽을, 양쪽 다 바꾼 항목만 나중에 고친 쪽을 쓴다.
function _mergeCase(b, l, s) {
  const base = b || {};
  const sNewer = (Number(s._mt) || 0) > (Number(l._mt) || 0);
  const keys = [];
  Object.keys(l).forEach((k) => keys.push(k));
  Object.keys(s).forEach((k) => { if (!(k in l)) keys.push(k); });
  const out = {};
  keys.forEach((k) => {
    if (k === "records" || k === "assessments") {
      out[k] = _mergeById(base[k], l[k], s[k], _pickItem);
      return;
    }
    if (k === "_mt") { out[k] = Math.max(Number(l._mt) || 0, Number(s._mt) || 0) || undefined; return; }
    const lv = l[k], sv = s[k], bv = b ? base[k] : undefined;
    const lChanged = !b || !_sameJSON(lv, bv);
    const sChanged = !b || !_sameJSON(sv, bv);
    let v;
    if (!b) v = sNewer ? (sv !== undefined ? sv : lv) : (lv !== undefined ? lv : sv); // 양쪽에서 새로 생긴 같은 케이스: 빈 칸은 다른 쪽 값으로
    else if (lChanged && sChanged) v = sNewer ? sv : lv;
    else if (sChanged) v = sv;
    else v = lv;
    if (v !== undefined) out[k] = v;
  });
  if (out._mt === undefined) delete out._mt;
  return out;
}
function mergeCaseLists(base, local, server) {
  return _mergeById(base, local, server, _mergeCase);
}

async function dataDelete(key) {
  try {
    const headers = await authHeaders();
    const user = await getCurrentUser();
    if (!user?.id) return null;
    const url = `${SUPABASE_URL}/rest/v1/bip_data?user_id=eq.${user.id}&key=eq.${encodeURIComponent(key)}`;
    await fetch(url, { method: 'DELETE', headers });
    return { key, deleted: true };
  } catch (e) { return null; }
}

async function dataList(prefix) {
  try {
    const headers = await authHeaders();
    const user = await getCurrentUser();
    if (!user?.id) return { keys: [] };
    const filter = prefix ? `&key=like.${encodeURIComponent(prefix)}*` : '';
    const url = `${SUPABASE_URL}/rest/v1/bip_data?user_id=eq.${user.id}&select=key${filter}`;
    const r = await fetch(url, { headers });
    if (!r.ok) return { keys: [] };
    const rows = await r.json();
    return { keys: (rows || []).map((row) => row.key) };
  } catch (e) { return { keys: [] }; }
}

// ── 외부 제출용 저장소 (shared_store 유지: 부모는 로그인 없이 접근) ──
const SKEY = (k) => `bipmaker::${k}`;

// 2026-11 보안: 공용 보관함은 로그인한 원장·선생님만 보고 쓰고 지움 (로그인 열쇠로 접근)
//   부모님은 '보내기'만 — submit_external 전용 통로 (saveExternalSubmission)
async function sharedFetch(query, init = {}) {
  const headers = { ...(await authHeaders()), ...(init.headers || {}) };
  return await fetch(`${SUPABASE_URL}/rest/v1/shared_store${query}`, { ...init, headers });
}
async function sharedRows(query) {
  const r = await sharedFetch(query);
  if (!r.ok) return null;
  return await r.json();
}

const bipStore = {
  async get(key) {
    try {
      const rows = await sharedRows(`?key=eq.${encodeURIComponent(SKEY(key))}&select=value`);
      if (!rows || !rows.length) return null;
      let v = rows[0].value;
      // 컬럼이 text든 jsonb든, 이중 직렬화된 레거시 값이든 안전하게 역직렬화
      for (let i = 0; i < 2 && typeof v === "string"; i++) {
        const s = v.trim();
        if (s === "") return null;
        if (s[0] === "{" || s[0] === "[" || s[0] === '"') {
          try { v = JSON.parse(s); } catch (e) { break; }
        } else { break; } // 순수 문자열(예: adminHash)은 그대로
      }
      return v;
    } catch (e) { return null; }
  },
  async set(key, value) {
    try {
      // 항상 JSON 문자열로 저장 → 컬럼 타입과 무관하게 get에서 복원 가능
      const payload = typeof value === "string" ? value : JSON.stringify(value);
      const r = await sharedFetch(`?on_conflict=key`, {
        method: "POST",
        headers: { "Prefer": "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: SKEY(key), value: payload, updated_at: new Date().toISOString() }),
      });
      if (!r.ok) { return null; }
      return { value };
    } catch (e) { return null; }
  },
};

// 짧은 내용 지문 (승인 후 내용이 바뀌었는지 비교용)
function hashText(str) {
  let h = 0x811c9dc5;
  const t = String(str || "");
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16) + ":" + t.length;
}

// ── 한글 조사 자동 선택 (받침 유무 판별) ──────────
// 마지막 글자에 받침이 있으면 josa[0], 없으면 josa[1].
// 사용: `${name}${K(name,"은","는")}` → "김주현은" / "민다혜는"
function hasJongseong(str) {
  if (!str) return false;
  const ch = String(str).trim().slice(-1);
  const code = ch.charCodeAt(0);
  if (code < 0xac00 || code > 0xd7a3) return false; // 한글 음절 아님
  return (code - 0xac00) % 28 !== 0; // 받침 인덱스 0이면 받침 없음
}
function K(word, withJong, withoutJong) {
  const last = String(word || "").trim().slice(-1);
  // 영문 이름은 끝 글자의 소리로 받침을 정한다 (Tom→톰: 은, Leo→레오: 는). 숫자 등 알 수 없으면 둘 다 적는다
  if (last && !isHangulSyllable(last)) {
    const w = String(word || "").trim().toLowerCase();
    if (/[a-z]$/.test(w)) return /(ng|[bklmnpt])$/.test(w) && !/[aeiouy]$/.test(w) ? withJong : withoutJong;
    return `${withJong}(${withoutJong})`;
  }
  return hasJongseong(word) ? withJong : withoutJong;
}

// 문서 표시용 이름: 성(첫 글자)을 떼고, 받침 있으면 '이'를 붙여 부드럽게.
// 김주현 → 주현이 / 이민수 → 민수 / (2글자 이하는 성 안 뗌)
// 안전장치: 빈값·공백은 '아동', 비한글(영문 등)은 원본 그대로.
function isHangulSyllable(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3;
}
// 중·고등학생용 문장: 나이가 '중1'·'고2'처럼 적혀 있거나 13세 이상이면 아래 문장으로 바꿔 쓴다 (원장 승인 2026-11-14)
const TEEN_SWAP = [
  // 학교 관심 DRA (2026-12-07): 중·고등학생은 카드 대신 손 들기·신호
  ["관심 요청 신호(카드·손 들기·정해 둔 신호)", "관심 요청 신호(손 들기·정해 둔 신호)"],
  // 2026-12-01 검토 반영: 청소년 문서에 남은 카드·그림·놀이 표현
  ["분씩 감각 놀이를 일정에", "분씩 감각 활동을 일정에"],
  ["미리 감각 놀이를 하게", "미리 감각 활동을 하게"],
  ["말·카드·몸짓으로 도구를 요청하면", "말이나 미리 정해 둔 신호·몸짓으로 도구를 요청하면"],
  ["'자기조절 순서' 카드(멈추기 → 숨쉬기 → 도구 쓰기)로", "'멈추기 → 숨쉬기 → 감각 도구 쓰기' 순서를 적은 메모로"],
  ["말이나 카드, 몸짓처럼", "말이나 미리 정한 신호, 몸짓처럼"],
  ["'멈추기 → 숨쉬기 → 도구 쓰기' 그림 카드로 연습할 수 있습니다.", "'멈추기 → 숨쉬기 → 도구 쓰기' 순서를 메모나 휴대폰에 적어 두고 연습할 수 있습니다."],
  ["말하기·카드, 아픈 부위 가리키기, '얼마나 아파요?' 그림 카드로 아픈 정도 알리기", "말이나 미리 정한 신호로 알리기, 아픈 부위 가리키기, 0~10 숫자 통증 척도 사용"],
  ["'보건실 가고 싶어요' 카드·손신호", "'보건실 가고 싶어요' 말하기, 미리 정한 손신호"],
  ["\"아파요\", \"도와주세요\"를 말이나 카드로 표현하도록", "\"아파요\", \"도와주세요\"를 말이나 미리 정한 신호로 표현하도록"],
  ["구강 자극이면 씹기 목걸이,", "구강 자극이면 눈에 덜 띄는 씹기 도구,"],
  ["(예: 피젯토이, 무릎담요, 씹기 목걸이 —", "(예: 필기구형 피젯 도구, 스트레스볼, 눈에 덜 띄는 씹기 도구 —"],
  ["\"이렇게 하면 봐 주시는구나\"", "\"이렇게 말하면 이야기할 수 있구나\""],
  ["촉각 자극이면 촉감 놀잇감,", "촉각 자극이면 촉감 도구,"],
  ["(예: '먼저-그다음' 카드)", "(예: 할 일 목록·순서표)"],
  ["'도와주세요' 카드나 말로", "'도와주세요'라고 말로"],
  ["(예: '도와주세요'·'쉬고 싶어요'가 그려진 도움 요청 카드를 책상 위에 붙여 두고 짚기)", "(예: '도와주세요', '잠깐 쉬어도 될까요?'처럼 말로 요청하기, 미리 정한 신호)"],
  ["순서표, 타이머, '누구 차례일까?' 차례 표시판)", "순서표, 타이머)"],
  ["(예: 요청 카드, 기다리기 토큰판)", "(예: 말로 요청하기 또는 미리 정한 신호, 타이머)"],
  // 2026-12-01 추가: 중·고등학생 문장 추가 (원장 승인 2026-12-01)
  ["예: '쉬고 싶어요' 카드 교환, '쉬어요' 말하기.", "예: '잠깐 쉬어도 될까요?'처럼 말로 요청하기, 미리 정해 둔 신호 보내기."],
  ["(예: 타이머, '지금-다음' 카드)", "(예: 타이머, 하루 일정표, 사용 시간 기록표)"],
  ["'지금은 안 되지만 이따가 가능'을 이해하도록 시각 지원과 함께 지도한다 (지금-다음 전략).", "'지금은 안 되지만 이따가 가능'을 이해하도록 일정표·타이머로 사용 시간을 보여 주며 지도한다 (지금-다음 전략)."],
  ["\"양치 먼저 할까, 옷 먼저 입을까?\"", "\"숙제 먼저 할까, 정리 먼저 할까?\""],
  ["\"5분 뒤에 정리할 거야, 이따 또 할 수 있어\"", "\"5분 뒤에 휴대폰 내려놓자, 숙제 끝나면 다시 쓰자\""], // 중·고등학생 말투 (2026-12-09)
  ["그림이나 순서표로 보여 주시는 편이 좋습니다", "할 일 목록이나 순서표로 보여 주시는 편이 좋습니다"],
  ["\"이거 끝나면 좋아하는 놀이를 하자\"", "\"이거 끝나면 좋아하는 활동을 하자\""],
  ["\"쉬고 싶어요\", \"도와주세요\"를 말이나 카드로", "\"잠깐 쉬어도 될까요?\", \"도와주세요\"처럼 말로"],
  ["언제 가질 수 있는지 미리 알려 주시는 편이 좋습니다. 예를 들어 타이머나 '지금-다음' 카드로 \"조금 있다가 줄게\"를 눈에 보이게 하시면 됩니다.", "언제 쓸 수 있는지 미리 정해 알려 주시는 편이 좋습니다. 예를 들어 타이머나 하루 일정표로 사용 시간을 눈에 보이게 하시면 됩니다."],
  ["원하는 물건을 언제 가질 수 있는지 타이머나 '지금-다음' 카드로 눈에 보이게 하시면 됩니다.", "원하는 물건을 언제 쓸 수 있는지 타이머나 하루 일정표로 눈에 보이게 하시면 됩니다."],
  ["특히 다른 아이와 함께 있을 때 필요합니다.", "특히 형제자매나 친구와 함께 있을 때 필요합니다."],
  ["처음에는 \"주세요\"라고 말하거나 카드를 건넬 때마다 즉시 반응해 주시고, 익숙해지면 \"조금 있다가 줄게\" 하고 잠깐 기다리게 하는 경우를 조금씩 섞어 잘 기다렸을 때 주시는 편이 좋습니다. 다른 아이가 가지고 노는 물건이면 \"빌려줘\"라고 요청하고 차례를 기다리게 하는 것이 적절하며, 사용 시간을 정해 둔 물건(예: 휴대폰·태블릿)은 정한 시간 안에서만 주시고 그 밖에는 언제 쓸 수 있는지 알려 주시면 됩니다.", "처음에는 말로 요청할 때마다 즉시 응해 주시고, 익숙해지면 \"이따 저녁 먹고 하자\"처럼 잠깐 기다리게 하는 경우를 조금씩 섞는 편이 좋습니다. 사용 시간을 정해 둔 물건(예: 휴대폰)은 정한 시간 안에서만 주시고 그 밖에는 언제 쓸 수 있는지 알려 주시면 됩니다."],
  ["관심이 필요할 때 \"봐 주세요\"라고 말하거나 '봐 주세요' 카드를 건네는 것처럼 적절히 표현하는 방법도 함께 가르치시면 되는데,", "관심이 필요할 때 \"잠깐 이야기할 수 있어요?\"처럼 말로 요청하는 방법도 함께 알려 주시면 되는데,"],
  ["그림 카드를 건네거나 \"주세요\"라고 말하는 것처럼 원하는 것을 적절히 요청하는 방법도 함께 가르치시면 되는데,", "원하는 것을 \"지금 써도 돼요?\"처럼 말로 요청하는 방법도 함께 알려 주시면 되는데,"],
  ["(예: '퍼즐 먼저 할래, 색칠 먼저 할래?')", "(예: '이 과제 먼저 할래, 저 과제 먼저 할래?')"], // 원장 승인 2026-12-01
  ["조금씩 기다리는 것도 함께 가르치시면 됩니다. \"잠깐만, 이것만 하고 봐 줄게\"처럼", "조금씩 기다리는 것도 함께 가르치시면 됩니다. \"잠깐만, 이것만 하고 이야기하자\"처럼"],
  ["행동 발생과 관계없이 정해진 시간 간격(예: ____분마다)으로 미리 긍정적 관심을 주어, 관심을 얻으려 행동할 필요 자체를 줄인다 (비유관 관심, NCR). 제공 시점이 도전적 행동 직후와 겹치면 몇 초 미룬다.", "행동 발생과 관계없이 정해진 때(예: 활동이 바뀔 때, 과제를 시작하거나 마칠 때)에 짧게 말을 걸거나 인정해 주어, 관심을 얻으려 행동할 필요 자체를 줄인다 (비유관 관심, NCR). 제공 시점이 도전적 행동 직후와 겹치면 몇 초 미룬다."],
  ["관심을 받을 수 있는 시점을 미리 예고한다. 예: '5분 동안 혼자 해 보고, 다 하면 선생님이 크게 칭찬해 줄게'로 예측 가능성을 높인다.", "관심을 받을 수 있는 시점을 미리 알려 준다. 예: '이 과제를 마치면 같이 확인하자'로 예측 가능성을 높인다."],
  ["칭찬할 바른 행동 목록을 미리 정해 두고, 그 행동이 나오는 즉시 구체적으로 언급할 수 있게 준비한다 (행동 특정적 칭찬). 예: '조용히 앉아서 기다렸구나!'", "인정할 바른 행동 목록을 미리 정해 두고, 그 행동이 나오는 즉시 구체적으로 언급할 수 있게 준비한다 (행동 특정적 칭찬). 예: '끝까지 해냈네'처럼 나이에 맞게 담백하게 인정한다."],
  ["짝수업·그룹 수업에 참여하는 경우에는 도우미 역할을 맡겨, 또래의 긍정적 관심을 적절한 방식으로 얻을 기회를 만든다.", "그룹 수업에 참여하는 경우에는 정리·안내 같은 역할을 맡겨, 또래에게 적절한 방식으로 인정받을 기회를 만든다."],
  ["관심을 적절히 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: 손 들기, '봐 주세요' 말하기, 관심 요청 카드 건네기.", "관심을 적절히 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: '잠깐 이야기할 수 있어요?'처럼 말로 요청하기, 미리 정해 둔 신호 보내기."],
  ["기다리는 방법을 함께 가르친다. 예: '기다리는 중' 카드를 쥐고 잠시 기다리면 관심을 제공한다 (지연 감내 훈련).", "기다리는 방법을 함께 가르친다. 예: '조금 뒤에 이야기하자'는 말을 듣고 정해진 시간만큼 기다리면 관심을 제공한다 (지연 감내 훈련)."],
  ["'도우미 역할'(칠판 정리, 유인물 배부 등)을 부여해 적절한 방식으로 관심·인정을 얻을 기회를 만든다.", "학급에서 맡을 수 있는 역할(기록·발표·자료 정리 등)을 주어 적절한 방식으로 인정을 얻을 기회를 만든다."],
  ["물건·활동 강화물을 그때그때 주기 어려우므로, 바른 행동 직후 토큰·스티커를 주고 정해진 개수를 모으면 미리 정한 강화물로 바꾸게 한다.", "물건·활동 강화물을 그때그때 주기 어려우므로, 바른 행동에는 점수·포인트를 바로 기록해 주고, 모이면 미리 정한 강화물로 바꾸게 한다."],
  ["관심이 필요할 때 적절히 요청하는 방법을 가르친다 (예: 관심 요청 카드를 책상에 붙이기, 손 들기, 정해진 신호).", "관심이 필요할 때 적절히 요청하는 방법을 가르친다 (예: 미리 정해 둔 신호를 보내면 교사가 눈맞춤·끄덕임으로 바로 응답하고, 긴 이야기는 쉬는 시간이나 수업 뒤에 나누기)."],
  ["아이가 얌전히 잘 있을 때 먼저 다가가 관심을 주시는 편이 좋습니다. 문제행동이 나오기 전에 미리, 자주(센터와 정한 간격으로) \"잘하고 있구나\" 하고 눈을 맞추며 칭찬하시면 되고, 집안일 중이라면 지나가며 한마디 건네셔도 충분합니다. 다만 문제행동을 한 바로 뒤라면 잠깐 미루셨다가 하시면 됩니다.", "아이가 문제없이 지낼 때 먼저 말을 걸어 주시는 편이 좋습니다. 문제행동이 나오기 전에 자주 관심을 보이고, 잘한 일은 짧게라도 알아봐 주시면 됩니다. 다만 문제행동을 한 바로 뒤라면 잠깐 미루셨다가 하시면 됩니다."],
  ["관심을 언제 받을 수 있는지 미리 알려 주시면, 아이가 안심하고 기다릴 수 있습니다. 예를 들어 \"이거 다 하면 안아 줄게\"처럼 예고하시면 됩니다.", "관심을 언제 받을 수 있는지 미리 알려 주시면 기다리기가 쉬워집니다. 예를 들어 \"이것만 끝내고 이야기하자\"처럼 말씀하시면 됩니다."],
  ["잘하는 순간을 놓치지 않고 \"혼자서 신발을 신었구나\", \"장난감을 제자리에 두었구나\"처럼 바로, 구체적으로 칭찬하시는 편이 좋습니다.", "잘한 일을 놓치지 않고 바로 말해 주시는 것이 중요한데, \"숙제를 먼저 끝냈구나\"처럼 구체적으로 인정해 주시는 것이 적절합니다."],
  ["관심이 필요할 때 적절히 표현하는 방법을 가르치시는 편이 좋습니다. 예를 들어 \"봐 주세요\"라고 말하기, '봐 주세요' 카드 건네기 같은 방법이 있습니다.", "관심이 필요할 때 \"잠깐 이야기할 수 있어요?\"처럼 말로 요청하는 방법을 알려 주시면 됩니다."],
  ["원하는 것을 적절히 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: 그림 교환(PECS), '주세요' 말하기, 요청 카드.", "원하는 것을 적절히 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: 말로 요청하기, 언제 쓸 수 있는지 물어보기."],
  ["원하는 것을 적절히 표현하는 방법을 가르치시면 됩니다. 예를 들어 그림 카드 건네기, \"주세요\"라고 말하기, 손으로 가리키기 같은 방법이 있습니다.", "원하는 것을 적절히 요청하는 방법을 알려 주시면 됩니다. 예를 들어 \"언제 할 수 있어요?\"처럼 말로 묻고 요청하는 방법이 있습니다."],
];
const isFoodOnly = (f) => !!(f && (f.foodOnly || (f.food && !f.objToo && !/휴대폰|폰|태블릿|게임|기기/.test(f.targetText || ""))));
function teenize(t, f) {
  const r = TEEN_SWAP.reduce((x, [a, b]) => x.split(a).join(b), String(t));
  return isFoodOnly(f) ? r.split("5분 뒤에 휴대폰 내려놓자, 숙제 끝나면 다시 쓰자").join("5분 뒤에 정리하자, 숙제 끝나면 다시 하자").split("(예: 휴대폰)").join("").split("\"이따 저녁 먹고 하자\"처럼").join("\"간식 시간에 먹자\"처럼").split("언제 쓸 수 있는지 미리 정해 알려 주시는 편이 좋습니다. 예를 들어 타이머나 하루 일정표로 사용 시간을 눈에 보이게").join("언제 먹을 수 있는지 미리 정해 알려 주시는 편이 좋습니다. 예를 들어 타이머나 하루 일정표로 간식 시간을 눈에 보이게") : r; // 간식만 빼앗는 학생 (2026-12-09 검토)
}
function isTeenAge(age) {
  const a = String(age || "");
  if (/중\s*[1-3]|고\s*[1-3]|중학|고등/.test(a)) return true;
  const m = a.match(/(\d+)\s*세/) || a.match(/^\s*(\d+)\s*$/); // 학교판에서 '15'처럼 숫자만 적은 경우도 (2026-12-06)
  return !!(m && Number(m[1]) >= 13);
}
const COMPOUND_SURNAMES = ["황보", "남궁", "제갈", "선우", "독고", "사공", "서문", "동방"];
// teen: 중·고등학생은 '세린이'가 아니라 '세린'으로 부른다 (2026-12-09)
function displayName(fullName, teen = false) {
  const raw = (fullName || "").trim();
  if (!raw) return "아동";
  // 전부 한글 음절인 이름만 성 떼기 대상 (영문·숫자 섞이면 원본 유지)
  const allHangul = [...raw].every(isHangulSyllable);
  if (!allHangul) return raw;
  // 3글자 이름만 성을 떼고 받침이 있으면 '이'를 붙인다(서연이). 2글자·4글자 이상은 성 구분이 어려워 이름 그대로 쓴다(이준, 황보다인)
  // 4글자이고 앞 두 글자가 두 글자 성(황보·남궁·제갈·선우·독고·사공·서문·동방)이면 성을 뗀다 (황보다인 → 다인이)
  if (raw.length === 4 && COMPOUND_SURNAMES.includes(raw.slice(0, 2))) {
    const g = raw.slice(2);
    return hasJongseong(g) && !teen ? g + "이" : g;
  }
  if (raw.length !== 3) return raw;
  const given = ["남궁", "황보", "제갈", "독고"].includes(raw.slice(0, 2)) ? raw.slice(2) : raw.slice(1); // 서문·선우는 서씨·선씨와 헷갈려 제외 // 남궁민 → 민이 (2026-12-09 검토)
  return hasJongseong(given) && !teen ? given + "이" : given;
}

// 외부 링크용 이름: 성만 떼고 '이'는 붙이지 않음 (김주현 → 주현, "주현 아동"처럼 자연스럽게)
function givenNameOnly(fullName) {
  const raw = (fullName || "").trim();
  if (!raw) return "아동";
  if (![...raw].every(isHangulSyllable)) return raw;
  return raw.length === 3 ? raw.slice(1) : raw;
}

// ── 외부 작성 링크: 토큰 인코딩/디코딩 ──────────────
// 토큰 안에 케이스 식별 정보를 담아 서버 없이 링크만으로 작동시킨다.
// { cid: 케이스id, cn: 아동이름, tg: 목표행동, sc: 척도id }
function encodeFillToken(obj) {
  const json = JSON.stringify(obj);
  // 한글 포함 문자열을 안전하게 base64로 (btoa는 latin1만 지원하므로 escape 처리)
  const b64 = btoa(unescape(encodeURIComponent(json)));
  // URL 안전 형태로 변환
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeFillToken(token) {
  try {
    let b64 = token.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const json = decodeURIComponent(escape(atob(b64)));
    return JSON.parse(json);
  } catch (e) { return null; }
}

// ── 외부 제출 저장/조회 (shared_store 재사용) ────────
// 제출 1건 = bipmaker::submit::{케이스id}::{제출id}
async function saveExternalSubmission(caseId, submission) {
  const sid = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const key = `submit::${caseId}::${sid}`;
  const value = { ...submission, sid, submittedAt: new Date().toISOString() };
  // 부모님은 로그인 없이 보내므로 '보내기만 되는' 전용 통로로
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_external`, {
      method: "POST",
      headers: await authHeaders(),
      body: JSON.stringify({ p_key: SKEY(key), p_value: JSON.stringify(value) }),
    });
    if (!r.ok) return null;
    return { value };
  } catch (e) { return null; }
}
async function listExternalSubmissions(caseId) {
  try {
    const prefix = SKEY(`submit::${caseId}::`);
    const rows = await sharedRows(`?key=like.${encodeURIComponent(prefix + "%")}&select=key,value`);
    if (!rows) return [];
    return rows.map((row) => {
      let v = row.value;
      for (let i = 0; i < 2 && typeof v === "string"; i++) {
        const s = v.trim();
        if (s && (s[0] === "{" || s[0] === "[")) { try { v = JSON.parse(s); } catch (e) { break; } } else break;
      }
      return v;
    }).filter(Boolean);
  } catch (e) { return []; }
}
// 공용 저장칸에서 이름이 prefix로 시작하는 값들을 모두 읽기 (확인 요청 목록용)
async function listStore(prefix) {
  try {
    const rows = await sharedRows(`?key=like.${encodeURIComponent(SKEY(prefix) + "%")}&select=key,value`);
    if (!rows) return [];
    return rows.map((row) => {
      let v = row.value;
      for (let i = 0; i < 2 && typeof v === "string"; i++) {
        const t = v.trim();
        if (t && (t[0] === "{" || t[0] === "[")) { try { v = JSON.parse(t); } catch (e) { break; } } else break;
      }
      return v && typeof v === "object" ? { ...v, _key: row.key } : null;
    }).filter(Boolean);
  } catch (e) { return []; }
}
async function deleteExternalSubmission(caseId, sid) {
  try {
    const key = SKEY(`submit::${caseId}::${sid}`);
    await sharedFetch(`?key=eq.${encodeURIComponent(key)}`, { method: "DELETE" });
  } catch (e) { /* ignore */ }
}


/*
 * BIP Maker — 도전행동 평가·중재 앱 (검단ABA언어행동연구소)
 * 통합본 패턴 반영: 로고 · 저작권 · PBKDF2 인증 · 관리자 계정관리 · 선생님별 데이터 격리
 *
 * ※ 아티팩트 미리보기용: 저장은 앱 상태(메모리)로 처리.
 *   나중에 GitHub 배포 시 Supabase(vdubgrxwijydwfabwpnk)로 교체 예정.
 *   - 관리자: 모든 선생님 케이스 열람
 *   - 선생님: 관리자가 추가, 본인 케이스만 열람
 *   - AI: 기본 템플릿, 필요시에만 AI 보강 버튼(크레딧 절약)
 */

// ── 브랜드 팔레트 (통합본 기준) ─────────────────
const PK = "#F5A0B1", PKL = "#FFF0F3", PKD = "#D4728A";
const INK = "#3A2C30", MUTE = "#9A8A8F";
const COPYRIGHT = "© 검단ABA언어행동연구소 (민다혜). All rights reserved.";

const LOGO_B64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAADwCAMAAAAJixmgAAABCGlDQ1BJQ0MgUHJvZmlsZQAAeJxjYGA8wQAELAYMDLl5JUVB7k4KEZFRCuwPGBiBEAwSk4sLGHADoKpv1yBqL+viUYcLcKakFicD6Q9ArFIEtBxopAiQLZIOYWuA2EkQtg2IXV5SUAJkB4DYRSFBzkB2CpCtkY7ETkJiJxcUgdT3ANk2uTmlyQh3M/Ck5oUGA2kOIJZhKGYIYnBncAL5H6IkfxEDg8VXBgbmCQixpJkMDNtbGRgkbiHEVBYwMPC3MDBsO48QQ4RJQWJRIliIBYiZ0tIYGD4tZ2DgjWRgEL7AwMAVDQsIHG5TALvNnSEfCNMZchhSgSKeDHkMyQx6QJYRgwGDIYMZAKbWPz9HbOBQAAAA/1BMVEWeW185L0bNanOuYGjacHUqJFR5aGsjGyI7Lkr63t7XmpkyKTxtFmTln6DgboI8MEvysbHMk5NBMk9cKy/IaW1ENFVAMlC3hoe6X3CumJn8gH7raGj8wb0AAP/0W6MAXwD/AP+pYpzytsL//6r/zMxVqlXbcIT//3+/Pz+/P3/bdIcAAAD3fHzxd4z7srBFNVb9hIc8PD33rKr///84LUQ5LUb/AAAtKDI+ME1VVVUwKDj/f3//qqo+ME06Lkc9MUsAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA7V20FAAAAQHRSTlMbXZ9W0BsLENv/nVQJ1OuNC2tcFmvgnUqTFvgF/wEDAgET/wMFA6ACBARPAP39/v3+BvsBcIwBFPEDLQID0bGvbavxgQAAC8pJREFUeNrtnAl32kgSgFvoBAQYY5zYzjmbmT0a0AkS4vr//2qrqlsHjp1kn1fymFQ9P4EMUvfXdXZLQsjfTAQDMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADXwrwppTfBPhLA/03MWlXy2+hYSHN5ViL5SfOxQPv5Dhcagnfy/2lAztSLBsiXlvFon0F95rAvddOhK03n8hxE3hpvjKxaP38Zxa9XFpyv7lk4EcWTXFrd9Em7Z5bNMYt+e/LBf4KSZhkXG2WS/81ddwy8F5bdDgqN+TGrxi42m15I2dKtf0+bP7oh+fEYrffiYsCFtqigRU2cQm8tHxQ/r7MWxcEvH8coyu5ocZ7f/0lOnZo0a5FOyXgeIx/DRn3eha96ThNtQosNjpGL+P+aDRCR35CTPnpUoAbVUcfJXwSuNfpDKpN4LOJ0qr/xzPuPL4YH96VVYdy4vGzwMmFAD+eKD0tYa/TqCXaVLBY/op0uyYgOglZlIV0GqpilWniP8ZCOhfiww2LHpszVWjUvO/pH/8xZbe8LQKLOmRZgOsLbKqOYmYihDaECwFuWLQvZ73FYmGBOt/Xs2JoWuw7nza11+CX2biy3pkV3i8WYWjK2RnwJU0Pv9bmKxIzXKCEYNu9SwWuJ0pjoFTAi4VZDcOlAZdTfwTOpKWBw8sF3jcCsig1fL8QF2vSSaPqMKXQCu5JaV0m8EZGVV0VWpG26dDcmBcbpaUwSxFXFbAUN/p/WdMc9ih3F7CmVYpZm/RrS2tR2jVvKuktyiht9W5uoHZ+EI12k414R1p/2z7sQ2FVyaIU2ukJ+XAW0AcfVijvkrs3DCwWNeYjCRfNa6ZOImLiXQ26WPp4DeDFfdggvpKDFRLHq9jpYKr4KsDwkZPM9Dd3TkzAsJkC/WUCL+qFrFLBKKMOJsevBWy5yl/vpIgr4NW79peouwfGmL0MF2opK0nkqOKNIWz949KAISndCGH2FlRa7pKGQWPYan9Fr2NgzEgqGYndbg8harBqSBdhq1tgtGQ5HQymWo/ijBeAR62n4o6BTekQYzyYXl1NB7HmrGXadtjqADiMawXPsIyMYyo04ooV31Ks7iBsdQDc7+O7fkzZV1cZcbyqmft9eAebTsJWB8ArBbwi4Lv4zIIV5Aq0TsAdhK3WgWE7wtdR+AwwWnhcG3bbYat94P7IahSUjvbVBu+Hfkyy6pO2W6622jfplfJhrLDCRSanFW710i9Fh639m/dhJSGlJSTGrDStSkoMWCjlJFG0atRd5OER4nzQ00JocjrFlQ23UUTXgbv1sNVN4XEfPi4thWhW0To162orS948cKPWWvZuTJo8bKbfxesuJomvMz0MsaiePmnSbYet11oAAGeeNsN1o85st9pqcZn2/sdLPBUwEA6uxNUgXnURtlq78uD+WMNmBUwapa5Ui3mxm7w54H19EfzJJS35rTZpU+6FI67kuzpsbfZvDVhIM/yBBwsw2ql23LJ63stRB2GrNZPePa9iuvJQAw8c5bFXyaBh5M5bA97sZlb4LO+nhoYHOkTVK9T1/94QMD4b3WteUKsurPVmeC0N8GgGvPoQi2RDK7ZO/EH78IfYeXMmTcTipmedSa+HV0ux0Ts5HWlRjz0IKUaVDJy2ZhCtXhB/us97X76itHsHwG63351JshOVsTqJlnqAanmjwH9DYWAGZmAGZuALB06S6lcMnL0SsWl+/Mtn2v4NgCOUqiNb2o0eV5BPiPN0weXD0fav4lei2/6ybbSsu9LszKOOvVDD578clFV7D9Icz9Q9SI4UPSXmrByHRA4G9b05ihVLywJP4H8s1VrQxs5wnNzPMvu+6x9LKpllLWo4G6bDYWpE0vVy6C3uwW4mD7nWk5841S/sJNIqp0SWfg56j8sYV/Ku7LRt3BoFdHoYTCRCUecjmQYpKP8Q5MExyvJjEaxhbNJbLSfCH956pxTHIz/hwBnXBsq1UeMPhy8Fxp6QpB9dL4hkkavdocwDbT90i/vYSXwNvEAFW3hb0k6NwWhVrV84cq0P/zIMsNfuKfAOgCongYGjcOvN17IIvGFwhN1DoAUGt+zJsTgegzkcUZQfwlfJRmy7CPLsxRou1iAHGHACHgb5Gke1kAevnAA46kGdfQlM5m+F6i4dodap3lEzDvYyHa6xXwjsZ3ngwRAaPgxEKqP02livjbQBbP+JHvwnugIemhmAB4gHbGKt5Bh45CLw/Ulw2kb/Dx9282B9OOQ5tnrQ/4MxSDM6/H24tJZLBx+YJODZw8NO3oT3pvyXUnBcrlpFwLWGV+ij5wEwKM3L3DW+Q+BSZ0Mv9zQwOtBwaAx9VPARwsI6mBRp1QkUQ/uGDWMIpvPzQC9+miiyQ3AcYk8QOM/8SAEHQSF9MOVlaJn6Ke9Kw7ichU5MCp4OaF1SAaP9HokLME9gyNIOcjeawAfY47VxMshvjuDSp8pqbcRRwGACCpgitBOtyRmg6SH4v3eyX6zhzIBQ4sqoIB8OcmzKNbI5aNjVDyeZ+OAGPhNLwKa6IZzupfwnKvhOaBVvQR2HAgOBAWoiYAjO4CvgpQhsgP5BYZkyafjEuL4+BJPrawN30KQRSpm0r1KSHXnBkOw4BfcoQA0T90XA9hGGGzoJZ/FIwxBkDnkwN+Z55cFjNzGVFxMwBel7awYuu8drwQO6+Ux5ceYFYK5IM1TA9nYLwHjKFC38mIHTuIHnoklTEPYCYwgvhdTx7pgZkzOTPuRIiKhHV7owHF7xIuA8OOlYvz6CNeP45vkpzQ45Rmml4P2VP14uIT8RMC1dQV6aJYIULL5dfa3WnrPJPDisXdsn4CNiktWgrdvQGIYwFzXsyeO8suhg7qF5nOZHtKoCorQsDC0Q5oYZRgM4wbUtjRwcOXpJHs6yVAuB21GUKR/O6F52+pkZekq2hzdOllGabPqbVnBDxSCfKXwRsBHkRnGEdx8JWBYnyLSuaxQuGvft7TXmWthMbg1ZOqcbIbAdNCUFx8ukY8wntszsl0Zpo8qGGQxzhrkf4laOwKRgi0qrJQbqPUXpBMDxjS8jzMEkq1LF0QHj7xaA1xB2PDpvodMS1Q6YmQ9GQaPqGka6TsvKwj16WWSrVOGvT8cTZOTgCC9lpMKA/eI8HMFpTqTgHIBRMwcqrg3DVgpe6tIKVUyPJ83Eg9ipMI13c+jbN9RVbh9U42VQBW8j28XCIz3drgt4o4BtiLmBNwe79qKP0TYth3rt4mBEkBe2Nhxpl+WFjWaiBsO3bRsSHGx9+8XA1/TO8zLaqyMGKVgXzz3wYkdWaWlGF4DBgwdalBcT8FONqEpLugdMpRjbbEr/E8O2DQMTIqTHKA+K84kF6GLrb7eOHJ5ZeCH9F2oYc/+w1HAOyQLEiDb4Iw7Vj45QoKa0BNJb3IMPlx5cefEegfOUjr+mzkdb0Bgm6DkBf4ZaI3MzSFwAnOVEjxHYQGDwW6jFoOVrW5cIBpZr9JWTV8sxe6mGax+O6hIWegh2Czn4AZebP32CQD0W9eQhtEjBIrki2d+t1G2jUV4H3oYeiklBCGDSuYeJ67OzxQIFdtDACSHzqp64JfBB/s+L+j8vLdPbCcptSlHFUHuT22IDWrV8R00DP+GOk5jWvbqkcoPzwvpBpB3tYL1tT1QNPDGe7Cvknvn8ZKjqIT158/nhVEYte6KOnaTlMNHEo5xwVlPuFlc8xKyxDOC4Z2sBCZ47qffETyzp77PEE50tLTQXGpLvriOVM/3k2dP65fHbZ1Y56Du6ZfqOUw6GHT1e5Ej8NoB/IM7muZ3vlnnka//qMK9aMjADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADMzADM3CL8l+bfVstzxxTAwAAAABJRU5ErkJggg==";
const LOGO_PDF_B64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAALkAAABiCAYAAAAMVHKwAAABCGlDQ1BJQ0MgUHJvZmlsZQAAeJxjYGA8wQAELAYMDLl5JUVB7k4KEZFRCuwPGBiBEAwSk4sLGHADoKpv1yBqL+viUYcLcKakFicD6Q9ArFIEtBxopAiQLZIOYWuA2EkQtg2IXV5SUAJkB4DYRSFBzkB2CpCtkY7ETkJiJxcUgdT3ANk2uTmlyQh3M/Ck5oUGA2kOIJZhKGYIYnBncAL5H6IkfxEDg8VXBgbmCQixpJkMDNtbGRgkbiHEVBYwMPC3MDBsO48QQ4RJQWJRIliIBYiZ0tIYGD4tZ2DgjWRgEL7AwMAVDQsIHG5TALvNnSEfCNMZchhSgSKeDHkMyQx6QJYRgwGDIYMZAKbWPz9HbOBQAAAns0lEQVR4nO19e1hU1732u2Zmz4UZYBiQi6OGADaIDuDUnkKC0STGniRGT4yQ5mBEqG2pxDzmmJxTcvIESfNoT09z9AsxJWmiolJPwJrP3PxqTKKRRHuiiOKFGKSJOnJ1gLnP7JlZ3x8zCzfDDBeLNj3M+zw+Mnuvtfbae7/rt3+3tRZBGMOCAmSkMgSgt6IvYYQx7qCgIxL8etmRB0MYfxuEX8wokKpNUQ93/qKhre/W9CSMG0GY5EGwtbBIW1JbY9i7srTgvoS03b12m3G48i6R2VD1h97cVzp/73juF09GbKzeYr1VfQ1jZEj+1h34LqI4Lbm9BIA+avIWVSRPgAjNcOVVkVzsww/wvyGErKF1dY6N1VtuUU/DGA1Ef+sOfNdQXlqmJJWV3q2FRdoYRYTGYuZGNCotZo7+MHHK6q2FRVrk53vLS8uUt6KvYYwOYZIHYENCnB0AsqLjXhpr3azouJcIIXS62aIe946FccMIkzwQ69dTAIiVRC8aa9W0yKQVe1eWFpTU1hi2FhZpx79zYdwIwiQXYGthkZYQQpmqciNtzFJHPgcAxUse6gi7Fb8bCJNcgOK05HbgxlQVhtQ4TeaBorVVpKDAg4qKMMm/Awi/hACkalPUHz+68usbleQMf7zSPK2ktsbw6bwKyT2HK93j1b8wxo6wJPfj7ZI3YwHgP+9fuDAUwYP5y0P50B+doru0Jn6V4p7DlW5aURF+zn9DhB++HwX/GNUHALdFKB8Idl4VyRNu9rTOkY4JseafY44CAHNJjmN3wxgDwiSHL++EFBR4ls/Mig/mVem124yef36MTJp390zhMav+LjJp3t0zfQGjoUiQJegurH22CQBCeVy2FhZpaUWFiNbViWlFhSg8GMYf4YgngG2FRZNRW2NY+oPc+aFUFUfLFcjTpww6xtk63MCUYZ8hI3rVH3pzS2rfNAAArasTAwApKPCU1NYYSgZXMVBKCSEknNk4TggbnvCRjhQUeE6sXrctLTJpxc26znnTt0/l/K5qUMx/a2GRNis67qUoaQwBgCPdX/97SW2NgVZUiEhlpfdm9WUiYcKTnAKEALS8tEz5y+jbTcOVZUZmjCJCI/x7LNfrtduM19z97wNApFQ0O0GWoAss8+eOK68trNm8Jkz08cGEJ/nWwiJtcW3N1XdWlubfl5C2O1Q56Q+mecX6OZLuw5+dZceYjm5/fe+4E/HjztbHl26vrrMU7hSrap/wjHf7EwkTXicvTktuJwA9EcKrwuD68pJIoZ8DofEJAOI/vE0Bbtz75ffy1CmXyIDacW9+QmFCS/Ly0jLlxuot1q2FRdpHp+gujaZOxF1phM7KJI6WK6CH/+emqRK9dpsx+ZUXJt2s9icSJrQk35AQZ98IQM0p7hptHcPB09dw8DSAsevjN4Kwp+Wvx8T2k/szDvVRk0c9yyFGEaFh/25Wt1SRPGHGKdavn9Bf2/HAhCU5ragQ/bUZhzcLFjNHT/X3PE8pJc919ij+1v35e8eEVleAsWUcCt1/QGgX4EhoNbfv+NZm3Q/4UnOFbfTabcZPrl3MLqmtMXwdqVKG54v+9Ziwn0Km637z1IvdI0nyXrvN2Gi6Wrb3y6OHdp091SU8x4I5ow0iMR94YBtzk9LnNPd8K1u6vboOuG4Uj/W+whiKCSnJ/ZMjDHtXlhaMRPBOZ2fzix8fWMjIvSZ+lWL2/bwG8OWjlNTWGAAU711Zun84PzuDhTiOUErJtuUrJwe0YWBl/EGgMMHHCRNSJ2eTI0JlHApR9Yfe3F1nT3Utn5kVf2L1um2/+Vmi5fHbp156/Paply6sfbZp78rSAgBYur267s8dV14bqb0+3v4585b4ye1L0qqrE7PkrHCUc3wxIUmOyvU0VMahEH/uuPJaVdeb9uUzs+JfuH/hgezJcUWcRMSz86lxmswlabf9NyP6juOf/upGulNSW2NgyVo3Uj+M4THhSP52yZuxBIQOl3HIcMXd+2tKKVn6g9z5qXGaTJfDSnm3dyC86XJYKeAzHpfPzIrfdfZUV6u5fcfNvocwxoYJR/KRJkcw9Nptxk+amnhCCB2urMthpVNVMt3SH+TOBwDmNQnju4MJRfKRJkcE4pRH7AV8rsLhyknlygnrpfp7wIQiOerqRAAwGlUlRhGhefr7OhkAmF3ek6HKcRIR73JYaR9v/xwYnTEbxq3FxCJ5fr4XGD0RWU7Lqf6e55n+HQgiUUjPGe07mNE4ktQP49ZjwpCcAoQQQvPy5kpHQ0RVJE9mqSOfy8ubKy2prTFctjibQ6kl39qs+ylA9q4sLbiRCGgYNxcTJhjEdoNoaDjiargt5SE1Zx4+87DT59P+8NlnuKiGI67RtL+Vt39+3vTtU1ftfHewMn28/fNNJ5qdwHUf+UiglBLU1w8RRu8Ye2OXlv68K1idMAYjbDCNAntXlhY8MCUuaDRTKleSpqs9Nd9/7eXiW92vMEaHCUVyCpA0bUr0f96/cOFkBTeqCQkckc7J0ChWSOVKEkovl8qV5GKP8bTZ5T3JU9dxANhHvdtZ7kl3aSn3ntkeD4xRghOCbYVFk5NmpmfZL3yrCizD8lzCGB4ThuRswvKa+FWK3/ws0TIWt18ocgsR2J7LYaXnjPYdp/p7ni+prTF0l5Zyk6qr+VD1h/TXv4LA+Tdef2v6HWkltN88pA8Hz5xf9I/lv9z/zutvTAqrLqExYQxPBpZcBfiIOJp/o2k3WJ3syXFFj98+9dLelaUFk6qr+dEuHFReWqZEfr53a2GRNlkTsyIYwQEgOU7zKCGEPvLznwW1AcLwYcKR/FbC5bBSTiLiWX7LaNctL39gIQghNHfenS9KpFKx2+UaNFuf/U7WxKwoLy1TEkJoeHeL0AiT/CaD5bo8MCVud3lpmbJ41/ary2dmxYcqTwES2dhoLy8tUyZrYoLmqDPiS6RS8aMz01cCvoERRnCESX4L4HJYqVSuJMtE8lcJIXTnsn/qCVXWvG9fBKms9K7QZ74iJHNgOXYsSRX5CwCIbGy037w7+PtGmOS3EJFS0exUbYqaTaAOxN7q1+OjliyxMl18NG3Gx6oz9m/Y+CCprPSyNRbDGIwwyW8CpHIlEXpbXLwaADBVJdP9+/y5QXVoSilhBuSPFtzzp+GkOMOAbh6neRQAkD/ut/K/AmGSjyMYsZuu9tR8abi6ZvdfLk/b/ZfL0z7ubH286WpPjbCscIc4tkg/IYSef+P1t+Jj1RkjEVyIZE3MCt+UvgJP2AAdignnJ99aWKR9/Papl4YL7twIWHv7r/Q8HipIU15appxutqjZ9DvMnEnMMpk8askSKwCcf+P1t9ISE8YUOWWD4dS3l9fMWbNmi2nfPiVrLwwfJkzuys0EI/juv1yexiKax6uqypQyqR4ArE5X4x/PtrAIqDVgPXLr1sIibe68O18cK8GF8BugWyIXL7bd+J3870SY5OOE/Vd6Hi+prTGUl5YpV+gzXwkgbPHMpITNK/SZO6xOV+P3pk3bDgAXLl1aqZRJ9cmamBXBVJPRqCzsfHysOuN4VVUZIWQLi5aO5/39PSNM8hCQypXElZ7qQdPpYe0WJsX3fnn0EACs0Ge+wsLwwiCORCoV+4lf7HY5NwNA1m1TBwgcjNDCQBA7x8oJy7O/2ZcjbIAORtjwDAHPPz9GxPo5ksCcFHFJiQjZmYOWjDhntO/YdfZUFwvgMIJLpFIx++d2uTxCwgoJGkhwVo7OyiRi/RyJsL5YP0dCZ2WSYBI+bIAGR5jkIUDOnA5plIZSIX6QnRmSWEJij+Y4AHgaj7vJmdOUREcGJbWwDTZQMnPm/BMQjoAKESZ5AJjkdv/Pcdp9+LOzgR6Y7sOfnRWdPn9T+yBUU9wul4fvvuZmx8mZ05ScOU2FXwYhBiKgYQN0AGGSB4G4pERkTE07bz11dshOypqLrTNCuR6/bDod1HUXjIzDwe1yebhJsRKxfo5EeEz4TyKVitl5oZ4+EAElhIYjoD6EDc8AuBxWKjlzGpPm3T1z0ry7If7D20PSbZm0Z8czNIoVunT9sxurt/Q8OjN9bdZtU6uEKsSNeE5ov5liKoiQ6IPOD9OOPwL64dju/H8vwsGgEJD8wxxCZ2WGfD5C8kvlSrKv9dsfsyDQ8aqqsqzbplaxsm6Xy/ONsXeH1elqBHwqxUhRTSb9Q5GcqSyBBisbXLvf+SC5pLYmvCcowiQf9uUbU9POB26EJbr8F/AffTrIu8LaerGnN4pNedtaWKRlRuAlTlovnLmTqk1Rf/bSCw2jCd8HuhBDHROeC0dAByNM8lGAk4h4IlFIhys/mrA+mzBRUltjYCH80eaoBPrchysnkUrFXdf6zv3jf7wy//T5E9cmuiQP6+SjAO/2cnAPPyBYzvh9CerdJ1ave4CnruNX7Xx3H2//XM0p7rotQvlAhkaxYvdfLk+jADnhU11GHcYfbbKWMAL6mxX5/0AI+XCiR0DDJB9HuBxWKuV8czsBFAl1dnYe8K3RcnyUbY5VXWHnJVKpOGyA+hB2Id4EBE6AFv79daSqb7TtBHpnAiOmI7kmByKgBRM7AjrhSH7yI84IANRtH3FVrPHGOaN9x2j3ARJ6Slo7OrfZKYnc/c4HyXZKIls7OrcJzwfWDUdAB2PCkJwtE/ch94kM8C3Ueav7MNq1ywNdgTN+9vOfRC1ZYi2prTFELVlinfGzn/9k9zsfJA9HdIaZSQmbU7Up6okcAZ0wJAd8C/ZcNLT1nTPab+luEGyFraXbq+vo8ePcSOWZerL//U8KS2prDGw/ofLSMuXWwiKtad8+ZUltjeHQhYtLhOWDtSGRSsWvlv30ThCCiRoBnVCG57Z9HyQCMHxrs+7PRlzRrbgmcy02dHc9BABmg0EKIORKWkIX4NLt1XX+YI4H13eHs5bU1rAVtj40bNt+Lj5WnTFcW8lxmkcJ8OFE9SNOKEleUltjoBUVoqXbq+uarvbU3OwdIoS+89EuLMRg4p1/Li8tU5rffTci2HmzTCanlBIT7/wzMHx+zEQ3QCcUyQEAlZWUVlSINh0++G8Xe4ynbxbRA4NDlsKd4rHu7jaSkTpSkEdogObOu/NFYGIaoBNKXQF8BiitrMQuoGvX2VPZJ1av28ZWrR2va7gcVtp0tadm0+GD/7br7Kmu7tJSTlX9xCAVRSmT6umsTCI5c3rIbCASHUmSXa4VWwuLXohcvPgqi9ayMpRSAsDGJmmQ6Egi6TcH1beF7ZWXlj01EUP8E47kgJ/ofuJ8/7WXi7cWFj2fERX1TxyRzrnR7VDYvkI8dR0XLtu8tbBIO6m6ekCCH2zvUAKwWp2uxu7Dn/0waGPX+q73lRBKKypEqKwcIPm25Ssn+9UftdFs+wrmERwn1/rA1Brg+pbrN3KfYfwdwi8Vx7/dujrxmvhVipvRdhhjw4SU5EIMSEoAmDmT4OzZG5Nw69dTrF9PtrV+k/R1pKqPFBRYAYRcn7C8tEy54XevDiuCRyNtxzJIw9I7jDDCCCOMMMIII4wwwggjjDDCCCOMMMIIYwi+sxOZB/y/hEAY0g6G8tIy5YZ75zlCnd+274PE4tqaqyO1E3jtvwe/cn5+vri+vn7Czt8cDQaRPC9v7pCJBElJiZ6RHmJ+fr64vb0jaO5Ewyj2pQ9EYK7GeKG8tEw52pk5wNjC32viVylOfu+rgedk7EiYdK51z5gSsm4l8vPzR5VbHuzds/d9pOEzviC/QNTe3iEe7XsejisMo22L8fVGODYsUrUp6lRtinqs9XTp+rjR1OsuLeUA33723zz1YvfymVnxlFISbFtAlja6tbBIe2L1um2h/u1dWVrA6tNhvl5Mgp9/4/W3zr/x+lvA9a1OhkNG2rKgKbSBYf3s9Bxd4DPwlRkctQxGwOz0HF2wYxlpy7S6dH1cYAptqjZFjSJflqkuXR8XTIDdGIaPsLLr6NL1cbp0fdz4XPOvw0CHden6OI5EzJdK5FNcbscVAJBK5FOISHRNHGl/u6HhiCtVm6JOjE3/UiwSx/dYZBlMUuln5C0T1hPWtTh79je3NPbcnf3wKQDJwnqBWBO/SvFK5+8dz/3iyYhfRt9uUkXy5OOvO7csrNm8JtiyCkzSXlj7bFNqnCZzuBu92GM83dDd9RDLKSeVlYMWCGLt79+w8cEFs2a8DwB2SiKjliyx7q1+PT70tt6UAIRmpC3TRitN98rEEfOdHtshu9PU1NRyrDkvb660oeGISz8jb1msavLbdt66uaHpg3XsuPD5A0BzS+PA9oesTI5uwdpIueZls8O47ljzwc3sqyGyqL+UcYpZTt5ukXEKldXZ/74oypbf32ONipFrL7q9rkM2V//zkyKnNVkcfZuONh94JiNtmfZc6x5Djm7BWjmnGjJwhPBQXkOVpscCJaV+Rt6yKEXcA7zbdbdITM7wbufhY80HN7PzqdoUtXbSzG8p8X5y5OQHj7BrAkBu1sIn5GIFdXjsQwYLO844M1zfWD8AoPF8w57hyknYg1RymuWRcs3LwQqZ+72xAP0/QCoAQMYpVJrE9m60+qSJShbzloxTqILVdbpsjwHYAyCZ1ctLHPyCGWbfz2sIIYYTq9e9CgAWM0e/F635cXlp2S+Rn29bE79KUdX1Zsh8ELafvfBYpFQ0e6pKpvMPgg9StSnzAZiGVM7P9wJAZlLSb9ghQ2fHKwB+8ogm5lqw6/nUH2LN1S38rUouehpQAwA4sXSlSqqGfobksYaGI3soKPk+5gIACEEK4FNnABhStSnqyfEztsklysU2p6Xt7uyHbS6Pfdux5oObZ1+4Q9yAI5CIZVMBgIhE1wDg5Pe+8vgHzq9EIvEDHq/nbkppL6X064aGI67s9JwkGadQeZyeDBGR3OG7LpkOAJrEzm60AlKxopgTS2eFepYA4OU9lmv+fgYOOP99AkCKXKJcfGfmj+6xufqfj5BGvwT4OEIpnQ0A95nUxnPwc0Wq3g4AKrEs6DVVYhkIJe8DWBLM3mBfTankiiZWNfltJ2+36NL1h4YbFBJGNgdv+ZhAtEl4khPL7pdxilkEoikAofC9n0EQEckdMk6hcvJ2C+9x/h4inGLn5GIF9VL3V/6f39iclojPvwyuP5WXlimLf/fq1a8jVcq0yKSBPSxjFBGae/q5XxNC1tC6OldVwZuh7gUA8P3XXh60YE+qNkW9P//RQ6lyZebAFoOVlX1bC4u0bBKDb+F6Yti/YeODwqlkaYkJxfs3bPwjKSj4UFie9Xdj9RZrdnqOTiVXPw0AZodxncvtuCKTROSo5OqnVbKYt3Tp+kOkhfTokTeon/eZ1EZxuj4uRq69KJMoVDanpU0sEsfLOIVKxilezs1aeA3t2AMAHg9PwQHU641l9XN0C9YqOGWPw2M7BIpeq7MfEOFUjm7BWgdv+XjYhySAodc7beYG0oH6gBP5QH3Bex7AR6yGhj2G7PQcHSO42WFcZ+WNu1SyuAdUUvV2pSx6EQCw/wHA5Xb0AwATTGZz12UFF7UJIUAIma6URS8iEGcAQOLhaCkCktw0iZ3dDQ1HXHnZD/0LAFDi/SRdl9obHacMKjgBQRZiU8uxZgDPsN/+T85P2W+/ugEA8U7ebjH2+ka4kMRHmw8M1A+GCJkqJVe38LcU3itW3rhLOPqmmy1qQoj1QNHaX6um8MRi5mins7M5QZag+2HilNVMmo9kPC6fmRW/aW5uLwDEJSR4SGVln9Hp+H0qUMVJRLyaU9wFoO72K990sjrFu7ZfLamtGZDiwvVN/Mc+ZGUYjpw5zQOAgosqAgCLo2+T4JO9587MH01XyqIXRXkTj96V+eCQflZ1vWnPSVjwcxnnI7jJ1ZFrM/e54zVpz6vk6qclIm5pVdebO4Pdo6WHv2NSZNLLQHCJ6HI7HmODRsFFbQz1rAAgStGXf7HiuprJILsQodDPyLPfdS39g5OJX3WjFZBzqvsAwOrsf/9Y88HNfgfBzlzdwiyVXP20SCRp7TZfypZzqvuCaQUXDW19Fw1tITmSm7XwCQCLiIi8C/i+WBAoiWyw6WfkLVNwyrUAYHX019bXf+AB4AnlaRogubCAzidhPmZ6ntNtO8ak1XV4EYBkXbo+br5Rb2Wf02A3wtrxS5ueNfGrFKqlMlHx7169evIjTvHDxCmrAR6dzs7mM33mDQkJCbsBwL9ldzGtq3NsrN4S6jlh19lTXbvOnhp0jCPSOYBvubc+3v45AMyfP9+Lw4eDSvGz7Z1rlTKpPi0xoTg+Vp2xd2VpASGkbrjl1ii8VwCfXSFUqSJkqqGfP9YviWweAHiJ+0U24GUK/SaVHE8TKro3VZuiTrpda4OFG6S/NrUca9bPkDwWq5r8NuAbYBDhlETELXV7+b1e6v6KfRUADFIjZ1+4Q4w8SKnV2wZgVigVFQBUUjU+5vumoSMBAAxCmysYPB6eKmRR2dQ7hBsDCGYAz52VyR05c5r39CMLADyUbwos47e/DPoZectUspi3AN9gU3BRG+fOfqjwmlnxZH19fVBbb4Dk9fX1Hl26Pk4li3uAI7JnmEHTee3roouGtr68vLkKSw9/h1Kq2RshU6Uw3U6I5pbGnmY0Al2+m2n/iyEiPi7tYYuzZ79UIo8GfC+EwnvFbO66DPgkGr23TkwIoSdWr3sN8OniZ/rMG5Zur667sPbZ5xJkCbq0yKQVWwuLnkd+/tXhpPnelaUFkxXcJPabI9I5GRrFCsC3uE+g4Vm8K7m9pBaDpPglTlrfd/iL/5v8yEMrJFKp+Ifzcl7A9uo6prcDPtcqADD1TCpWFGen53xc1fJmc3Z6jk4iks4HAIurb6XdaWoKJd0AwO40DbxUp73RaotIb4uQqVJSJs+5BifghN0SWEcmjVCw53m0+cAzuVkLn5BLlIvtvLXNA9d+9oWw86ZyNhjY80YXkKpNKY6PS3tYLlZQAPB4vc/KOMUsO2/dzIkkJwHA4bGTc60HBojTb7p6MFY1GUpZ9KIc3YK1mbxxl55EzOfEsp8CfnVDGh0gDH0IdLEKse9gp1qTiG4RkSwBAKfLZve7GgfKEEJojm7BWqlYUcnuzebqfz5KPmmXTKJYrI3BYk32Q5vbu8//6qKhrU/YvgTwfQbUEebXJCLpfGZAOnn7GZOje/lFQ1tfqjZF3dBwpA9AM/v0MsNp4KFzCtVdmQ9+LRaJfRMBLEhOmZykopReHniBvN0SqNKUl5YpmRrCdPFeu8347EcHDlBKyTvFvxiQ5lMkMb/06+YhpfmStNv+O/AYddtdF3uMLZsOH/w3AHius0cBwErr6sSEFHiOV1WVMSn+jbF3B/Ok5M67cweT5v7dGwZ0c/bVszh79ouopC1CppoVhUkNd2U+2MWkt9XZ//7R0wd2AoB+Rt4dQTsMwOWeYmRuw8YvTgwcd/L2M/4/k4fck18/J4RM16Xr4+xOU5NKqoYIogU2c9+vEOkrx4jJkJc3V+oxKx5jv5mXQ0QlEYBPitrs/Q42iHKzFj7BPEUXDW198Zq0TSq5+ulIueZl4aC1OvvfN7u6f0IJfUBMuGymTjCwwRUCBrQCd2c/bHPydku/6erB+voGDwAP4DNYo+STdsk4xSx2LSZ8U7Up8xJip9coZdGLFJxybWJs+uLIyPilfvUbgECSM4I73NZ3rY7+WqFbRjgyvNS9z+rsny6WdDvXxK9SnIz76iurqf99pSx6EXu5Tt4neRxu67u823nYyhv3c0T2DICYQAf+hnvnOfxS/FV2jUbT1bLWTb82m999N+LTD93v6X9sM8YoIjQ/TJyyek38qn9Ffr7D7xceMrPmYo/xdOCx1DhNZmqcIvOF+xceALBww+9e7Z5utmiRf7YduL7Pjtvl8hw9/MUL9PhxzmwwSPfv6/7X5AddK4bTzZtbGnt06fpcIkoql0siHiWEpDh5+xne4/yoy9j6UkbaMu19JrXxc7QMebMej1sEiU8vrq/36fPZ6TlTI2SqFCdvt3zW9F4WAOTqFv5WxikGJGRG2jKtyY56qdheqZRFL5KIpBeZcOKp87fCa0RHTV4AAMyY85oi6pXSqCxCyNQhHQKgkqq3q6Tqgd+U0ssiKuEBTPertM/kZi08JRFxS2XiiNk2l+mUl3o+7Ta2bffzZGd2ek6TglOuZV9v/33pFLKo7GDXZOA9zo8AID4u7eHoqMl2ntoONbc09sg51X0yTjHL5rS0eahry7Hmg5sz0pZp79HrFnWauE+/OL1nSW7Wwic4Ins1QqZKsfOmOwAMuG8lAHCudY9Bl65PhT8wruQ0y3N0C9YG6wiF94qTdxwTqiYAlmSkLdNqEju7AaDfbI0KdOncna2FjFOoOnoMA+eYFN9aWKRlUrzT2dm8dHt1HbZXA4AVAO4xlZbdp0jbDQArl0W/RggpphUVQV2J39v8n4MeZKo2RV235JFNGRrFitQ4TebT8xb8ByGkmB4/3kXIHG+gFC+prTH4ScwDsJ7PeT2kNGfX8N/POgDrUAQRaq4bLHl5WltV6x6XPnawdwUAKKF7ACySihWVuVkLr9mdpibmgqPE+wkrBfxoSN1zrXsM2ek5eZEk9kWvl85yuK2f8G7n4W5j23uAX01ymZrM5q7LsarJ8FL3PnZNt5fvAQAC+qnDYydCvzX7Wy5WUN7rni0RcWovcR8CgLMnaSIAw9FTB3YCGGIUMxvC0jN47aSMtGXaSZGipmDvKxRUUjXMDuM6AJutvHEXEYmuWVw+/3l5aZny0NGv7xWLon+lUdn+mJG27L+OntqzU5eu3++xpMjOtTYYgOuCdECSM+LlZi18QiVVhzRGAJ+kZr5JZrCKJW1OYk16m3c7Dze3HNkMXNfD/BdLDmxHIMVfEh4/sXrdtlDXTotMWlFeWvYk1q+3ob5eBP8njWH5zKz4nWeaurF+PcH69ZQQ0vf9114uvrD22dmpcmVmhkaxYk38qtVkzhx7Xt5cKZPiDCzSGQyhpDngUwNEFvWX7pOub77An5YwKTKgu/vhdvMXWXnA/rbNJHkhQqZKkUExIEGdvN1idlx7wWfEEjsweK0UZg/5P8mPAL7AiFIeXZgyec7LNqelTUzENk4+CQpZ1G+7zZeyPXC1A4CQoKnaFHV8XNrDDo+dUK83lkA0xe61XiEi0bUe2+X/19zSuEt4XRbQSdWmqBNip9cQiDNMro7c6Dilya++oqFhT192eg6A6y7E+0xq43HFpU0SCZfq8bhFYrHE6/G4RcB1l6PV2f8+ALBzYrHEa7Kr64EBbg4Mqo3VW6y5WQvBvkasX75yjUPe2wDJAyNwTNUIrCAVKyqFv/15CB6ORMyXS5SLCRWl5OXNfQ0ATsJnaOTn54uvXOh/knc54XGnyIDGoFIc8KkWAIJEL3lYzBwFrntaTPv2yeGX9kJsW75y8sORiq73lq+MpxUV7aSy0utfMiIT8AWdUAvD5scKfir0i6cuuL8ksC0AgH9PT6E0Z54W5k0xdiRM0saIZnmcnghduj4uKSmxNy9vrrS9vQP5+flob+9419Dhnea0t1qB67ktqdqUH0zSpKzkJLJ5YsIZnbyt186bappajjW70qZo0YWgHgPAJyE1iZ3dnn7FBua1sjktbQqpknO5HckyTqGSQbFdRCVtJMo8E6AkL+9uLikp0XO5pXfNSJ4VlS5uU5ex9aWk27U2ITeSbtfaFE4/OV3SpKSkxF5jB8XM2aRDkzhXauxIMBp6vdPEEoMTGNDHh7gOM9KWaZUyLHK4re9+cfpPj4TqS6o2Rf0gf6/z46g+zcBBrykL8AXXhGkV95nUxo+j+jTCqHrI2foSIvnjkeYPdgUevyvzwbJg5ZmhAoRMmBn0eQsmxVvN7TtgDtUjIFYSvShGEaFh0jzYQjkBLkRDCXzSnXlYgOtrhAt18W+MvTvQ8VHIaydrYgbp5kJPSyCaWxp7mlsagcFfGeF6hgPSx+873gxgc2A7TGKLxT4XIot4CttItaeotZNm3g8A1yxXHxPaUrp0fVyUNPFohEyVYuiImAQQQ0MDXP4YSCUA2HnrZg/lm/qtUZ8AQLTSdC/g183l6qf7FfpNDQ17+gJ90CyVABhI4jKcax16nwzB8nGuXOi/l0WJ8/PzxYmHo6Ud8/pdAJAWGy/fWL3FytIhWmCCdtCCb756colysTYGi9nRlhhfOWl6TnZTy7HmNfGrFCFJ7qbuR/Uz8hyAj8BOl80OAGKReEiiFOBz+/g/t8ksPyGwjMNjJ+JI+9tHGo7wpKDAI5TivXabMTBaGYi9K0sLmG5+j5379UZgTbAywt9sGxNOIuIBSNka4YG6+Iyf/fwnw137/BuvI1A3p3V14qeePDConFgkjmfRyGDt9No6Twktf8D3FWVqTXt7hzgwg9Hj4SmVXPdSCXFxQZtJe8q3d5dUIp+iS9fH2cx97ohItUQMaVKw9xURqR547zZn/9GA3I+d2ek5Oo7Izsg4xSw/6QcJKP9XSwX4AkT36JdkMT0e8L1nuVhBO03cp+w+hAOEDZjcrOtqWH19vWdN/CphOSsAeKn7K4fb+q7XQ4dNQRCCwnOOqWdVXW/aQ5JcLlEulquUAyNEaHEz74kQLPLJPpHB2lSKpJetZoD4H1pWdNxLqkhfdLPRdLUM8GUhxiUkDNJjra1pBADKPzw84Gn5XrTmx1sLi34tNAClciVZkqYc4kJkpy/2GE/v8TqeBIJ4VCgloRbXjHQ6He8Ye8vT/Hv8DGxTkg9UFfgCP5rEzm6nRW1hYflg7VBKLyulGh7AdGHQKODLNyAJ2XE7b6oRiznC/OnseH5+vri+pt7D65wfyTjFrEi55mWpWFEZJU3sAq4HoqzO/vfP3fWn9vIFZcrWa12O+vr6njszJx2SQbEoVjX57buzH7Z4vJ4uwDdImYS2OS1tFlfPfmAwScWSNqfNmdgWIVOlMJVHGHllf8ep7JZUbcptgX7rQBAqChkwE9odN4oBkrMHd/TUgZ05ugWxck6lc3v5IZ2TiDi1y2Nvjo5TmoT1mlqONedmRa2UiSPmB6vH6tqdpiaWL/6tzbo/zZy0otPZ2fzph+73ykvLlHHVW2zBcskthTvFVV1v2pmnxSUyG76OVPUxXzqA51LUivS2PvtQXx0Ao9Px+5zfVW2hlJKN1Vtg4p1/jgcymEeleNd2EmqdQFpRIVpaWdl1/o3Xt6UlJlz/2gjyPRoajrgy0pZlaFTWf/F4+KA56GIxR7zE3RTs3HDwv+h1gccZ8fzBIJ9bTxIxGwAH+Owqt5ff23Wt9T3UwLsR1wNoX5z+05Ic3YK1nEQ2z+ulsxRSJQcALrfjG4fb2ub28nuZNyPwus0tjT0ZacvmE5H1XwB/bk2Qe3V7nJeDEZz12+40NXFEdsblsYd0NABDo8gjYazlbzq2FhZpg+WKBwPLBS8vLVOyvOzh8sODtiFYcYotpTyaVahYmbEsvzyeGL988ImHoC93NA80mHE51lkfN7LwZLA6wfLDA+uwRTLHcq2xYrjQNcNoZlrdCJhhJ2w7wIU7BMwWCOxPeWmZ8siZ0/xwM26EcZHhMNKsHUopeSrhp/LvlOQdb5SXlinHKo1vpE6odm5FnTD+tvj/lt0nHnCodOcAAAAASUVORK5CYII=";


// ══════════════════════════════════════════════
//  간접평가 척도 정의 (FAST · QABF · MAS)
//  각 척도: 문항 배열 + 기능(function) 매핑
// ══════════════════════════════════════════════

// ── FAST (16문항, 예/아니오/해당없음) ───────────
// 기능: 사회적정적강화(관심/선호물), 사회적부적강화(회피), 자동정적강화(감각), 자동부적강화(신체/통증)
const FAST = {
  id: "FAST",
  name: "FAST",
  fullName: "기능평가 선별검사 (Functional Analysis Screening Tool)",
  scale: "yn", // 예/아니오/해당없음
  functions: {
    social_pos: "사회적 정적강화 (관심·선호물)",
    social_neg: "사회적 부적강화 (회피·도피)",
    auto_pos: "자동 정적강화 (감각자극)",
    auto_neg: "자동 부적강화 (신체·통증)",
  },
  items: [
    { q: "대상자가 관심을 받지 않거나 보호자가 다른 사람에게 관심을 줄 때 문제행동이 발생하는가?", f: "social_pos" },
    { q: "선호하는 항목이나 활동에 대한 대상자의 요구가 거부되거나 이를 빼앗길 때 문제행동이 발생하는가?", f: "social_pos" },
    { q: "문제행동이 발생할 때, 보호자는 보통 대상자를 진정시키거나 선호하는 활동에 참여시키려 하는가?", f: "social_pos" },
    { q: "많은 관심을 받을 때 또는 좋아하는 활동을 자유롭게 이용할 수 있을 때 대상자는 보통 바르게 행동하는가?", f: "social_pos" },
    { q: "업무/학습활동을 수행하거나 활동에 참여하도록 요청받았을 때, 대상자는 주로 소란을 피우거나 저항하는가?", f: "social_neg" },
    { q: "업무/학습활동을 수행하거나 활동에 참여하도록 요청받았을 때 문제행동이 발생하는가?", f: "social_neg" },
    { q: "과제가 제시되고 있는 동안 문제행동이 일어난다면, 대상자는 대개 과제로부터 '쉬는 시간'을 가지게 되는가?", f: "social_neg" },
    { q: "아무것도 할 필요가 없을 때 대상자는 바르게 행동하는가?", f: "social_neg" },
    { q: "근처에 아무도 없거나 보고 있지 않아도 문제행동이 발생하는가?", f: "auto_pos" },
    { q: "여가활동이 가능한 경우에도 문제행동을 보이는가?", f: "auto_pos" },
    { q: "문제행동이 '자기 자극'의 한 형태로 나타나는가? (예: 손 흔들기, 빙글빙글 돌기 등)", f: "auto_pos" },
    { q: "감각자극 활동이 나타날 때 문제행동이 일어날 가능성이 적은가? (예: 클레이, 모래놀이 등)", f: "auto_pos" },
    { q: "문제행동은 며칠 동안 발생하다가 발생하지 않는 상황이 순환적으로 일어나는가?", f: "auto_neg" },
    { q: "귀 질환이나 알레르기와 같은 반복적인 고통스러운 질환을 가지고 있는가?", f: "auto_neg" },
    { q: "대상자가 아플 때 문제행동이 일어날 가능성이 더 높은가?", f: "auto_neg" },
    { q: "신체적인 문제를 경험하고 있고, 이런 문제가 치료된다면 문제행동은 대개 없어지는가?", f: "auto_neg" },
  ],
  // 원본 FAST 검사지 앞부분(문항 앞 사전 정보). 16문항 응답 전에 작성.
  preInfo: [
    { key: "behaviors", label: "문제 행동", type: "checkbox",
      options: ["공격성(Aggression)", "자해행동(Self-Injury)", "상동행동(Stereotypy)", "파괴행동(Property destruction)", "기타(Other)"],
      hint: "상동행동: 반복적으로 나오는 행동(예: 손톱 물기, 제자리 돌기, 이상한 소리내기 등) · 파괴행동: 책 찢기, 장난감·가구 등을 부수는 행동" },
    { key: "behaviorDetail", label: "문제 행동 구체적 모습", type: "textarea", placeholder: "행동별 구체적인 모습을 적어주세요 (예: 공격성 - 꼬집기·깨물기 / 상동행동 - 박수치기·소리지르기)" },
    { key: "behaviorOther", label: "기타 문제행동 (직접 입력)", type: "text", placeholder: "위에서 '기타'를 선택한 경우 구체적으로 적어주세요" },
    { key: "frequency", label: "빈도(Frequency)", type: "radio",
      options: ["매시간 발생", "매일 발생", "매주 발생", "더 적게 발생"] },
    { key: "severity", label: "심각도(Severity)", type: "checkbox",
      options: ["경도 : 파괴적이지만 재산이나 건강에 대한 위험은 거의 없음", "중등도 : 재산 상 손해 또는 경미한 부상", "중도 : 보건이나 안전에 대한 중대한 위협"] },
    { key: "highDaysTimes", label: "발생 가능성이 가장 높은 상황 — 일/시간(Days/Times)", type: "text" },
    { key: "highSettings", label: "발생 가능성이 가장 높은 상황 — 상황/활동(Settings/Activities)", type: "text" },
    { key: "highPersons", label: "발생 가능성이 가장 높은 상황 — 특정인의 존재(Persons present)", type: "text" },
    { key: "lowDaysTimes", label: "발생 가능성이 가장 낮은 상황 — 일/시간(Days/Times)", type: "text" },
    { key: "lowSettings", label: "발생 가능성이 가장 낮은 상황 — 상황/활동(Settings/Activities)", type: "text" },
    { key: "lowPersons", label: "발생 가능성이 가장 낮은 상황 — 특정인의 존재(Persons present)", type: "text" },
    { key: "antecedent", label: "문제행동이 일어나기 직전에 보통 무슨 일이 일어나는가?", type: "textarea" },
    { key: "consequence", label: "문제행동이 발생한 직후에 보통 일어나는 일은?", type: "textarea" },
    { key: "treatment", label: "현재 치료를 받고 있습니까?", type: "textarea" },
  ],
};

// ── QABF (25문항, X/0~3점, 5기능 각 5문항) ──────
const QABF = {
  id: "QABF",
  name: "QABF",
  fullName: "행동기능 설문지 (Questions About Behavioral Functions)",
  scale: "q0123", // X 해당 없음 / 0 절대 아님 / 1 드물게 / 2 때때로 / 3 자주
  functions: {
    attention: "관심습득",
    escape: "회피",
    nonsocial: "비사회적 (자기자극)",
    physical: "신체적 (고통)",
    tangible: "물건·활동 요구",
  },
  items: [
    // 검단ABA 실제 양식(행동 특성에 대한 설문 QABF 한글)과 같은 문구 (원장 결정 2026-12-08). 이 문항들은 '어떤 상황에서 대상 행동을 합니까?'에 답하는 형식
    { q: "관심을 얻기 위해", f: "attention" }, // 1
    { q: "과제나 학습 상황을 회피하기 위해", f: "escape" }, // 2
    { q: "'자기 자극'(Self-Stimulation)을 위해", f: "nonsocial" }, // 3
    { q: "통증을 느낄 때", f: "physical" }, // 4
    { q: "좋아하는 장난감, 음식 등을 얻기 위해", f: "tangible" }, // 5
    { q: "꾸중 듣는 것을 좋아하기 때문에", f: "attention" }, // 6
    { q: "옷 입기, 이 닦기, 공부 등 무엇인가 하라고 지시받았을 때", f: "escape" }, // 7
    { q: "방 안에 아무도 없을 때", f: "nonsocial" }, // 8
    { q: "아플 때", f: "physical" }, // 9
    { q: "무엇인가를 빼앗겼을 때", f: "tangible" }, // 10
    { q: "주의를 끌기 위해", f: "attention" }, // 11
    { q: "무언가를 하기 싫을 때", f: "escape" }, // 12
    { q: "할 일이 없을 때", f: "nonsocial" }, // 13
    { q: "뭔가 신체적으로 불편할 때", f: "physical" }, // 14
    { q: "다른 사람이 자신이 원하는 것을 갖고 있을 때", f: "tangible" }, // 15
    { q: "다른 사람의 반응을 얻기 위해", f: "attention" }, // 16
    { q: "혼자 있고 싶을 때", f: "escape" }, // 17
    { q: "주변 상황과 관계없이 반복적으로 그 행동을 함", f: "nonsocial" }, // 18
    { q: "몸 상태가 안 좋기 때문에", f: "physical" }, // 19
    { q: "친구가 자신이 원하는 걸 갖고 있을 때", f: "tangible" }, // 20
    { q: "그 행동을 할 때, '이리 와서 나 좀 봐 주세요', '나를 보세요'라고 말하는 것 같습니까?", f: "attention" }, // 21
    { q: "그 행동을 할 때, '날 좀 그냥 두세요', '이런 것을 시키지 마세요'라고 말하는 것 같습니까?", f: "escape" }, // 22
    { q: "주위에 아무도 없을 때에도 그 행동을 즐기는 것 같습니까?", f: "nonsocial" }, // 23
    { q: "그 행동이 아이의 건강이나 몸 상태가 좋지 않다는 것을 보여 주는 것 같습니까?", f: "physical" }, // 24
    { q: "그 행동을 할 때, '(장난감, 음식 등을) 주세요'라고 말하는 것 같습니까?", f: "tangible" }, // 25
  ],
};

// ── MAS (16문항, 0~6점, 4기능 각 4문항) ─────────
const MAS = {
  id: "MAS",
  name: "MAS",
  fullName: "동기사정척도 (Motivation Assessment Scale)",
  scale: "s0to6", // 0 전혀 아님 ~ 6 언제나
  functions: {
    sensory: "감각추구",
    escape: "회피",
    attention: "관심얻기",
    tangible: "획득",
  },
  // 검단ABA 실제 양식(도전적 행동 동기사정척도 엑셀)과 같은 순서·문구 (원장 결정 2026-12-08)
  // 감각 1~4 / 회피 5~8 / 관심 9~12 / 획득 13~16 — 종이 양식 사진을 번호대로 읽어도 기능이 맞게 들어감
  items: [
    { q: "위의 행동은 오랜 시간 혼자 있을 때 나타납니까?", f: "sensory" }, // 1
    { q: "주변에 아무도 없으면 아주 오랜 시간동안 반복적으로 일어납니까?", f: "sensory" }, // 2
    { q: "위의 행동을 하는 것을 즐기는 것으로 보입니까? (소리, 냄새, 맛, 시각적 즐거움)", f: "sensory" }, // 3
    { q: "위의 행동이 발생할 때, 주위에서 일어나는 일을 의식하지 못합니까?", f: "sensory" }, // 4
    { q: "위의 행동은 어려운 과업 수행을 요구받을 때 일어납니까?", f: "escape" }, // 5
    { q: "위의 행동은 어떤 요구를 할 때 일어납니까?", f: "escape" }, // 6
    { q: "어떤 것을 요구할 때, 상대방을 당황스럽거나 화나게 하려고 위의 행동을 하는 것 같습니까?", f: "escape" }, // 7
    { q: "주어진 과제를 멈춘 후(1~5분 내) 위의 행동이 중지됩니까?", f: "escape" }, // 8
    { q: "위의 행동은 다른 사람들과 이야기하고 있을 때 일어납니까?", f: "attention" }, // 9
    { q: "위의 행동은 대상자에게서 관심을 다른 데로 돌릴 때 일어납니까?", f: "attention" }, // 10
    { q: "관심을 주지 않을 때, 상대방을 당황스럽거나 화나게 하려고 위의 행동을 하는 것 같습니까?", f: "attention" }, // 11
    { q: "상대방(타인)과 함께 시간을 보내기 위해 위의 행동을 하는 것 같습니까?", f: "attention" }, // 12
    { q: "위의 행동은 가질 수(먹을 수, 할 수) 없다고 알고 있는 물건, 음식, 활동 등을 얻고자(먹고자, 하고자) 할 때 일어납니까? (제한된 것을 얻고, 하고 싶을 때)", f: "tangible" }, // 13
    { q: "위의 행동은 좋아하는 음식, 활동, 물건 등을 제거했을 때 일어납니까?", f: "tangible" }, // 14
    { q: "위의 행동은 요구 사항(물건, 음식, 활동 등)이 제공된 후에 짧게라도 행동이 멈추었습니까?", f: "tangible" }, // 15
    { q: "원하는 일을 할 수 없을 때 위의 행동을 하는 것 같습니까?", f: "tangible" }, // 16
  ],
};

const SCALES = { FAST, QABF, MAS };
const SCALE_LIST = [FAST, QABF, MAS];

// 응답 옵션 정의
const SCALE_OPTIONS = {
  yn: [
    { v: "yes", label: "예", score: 1 },
    { v: "no", label: "아니오", score: 0 },
    { v: "na", label: "해당 없음", score: null },
  ],
  q0123: [
    { v: "x", label: "X", score: null, hint: "해당 없음" },
    { v: "0", label: "0", score: 0, hint: "절대 아님" },
    { v: "1", label: "1", score: 1, hint: "드물게" },
    { v: "2", label: "2", score: 2, hint: "때때로" },
    { v: "3", label: "3", score: 3, hint: "자주" },
  ],
  s0to6: [
    // MAS 원 척도 기준: Never / Almost never / Seldom / Half the time / Usually / Almost always / Always
    { v: "0", label: "0", score: 0, hint: "전혀 아님" },
    { v: "1", label: "1", score: 1, hint: "거의 아님" },
    { v: "2", label: "2", score: 2, hint: "가끔" },
    { v: "3", label: "3", score: 3, hint: "중간 정도" },
    { v: "4", label: "4", score: 4, hint: "대부분" },
    { v: "5", label: "5", score: 5, hint: "거의" },
    { v: "6", label: "6", score: 6, hint: "언제나" },
  ],
};

// ── 채점 함수: 응답 → 기능별 점수·순위 ──────────
function scoreAssessment(scaleId, answers) {
  const scale = SCALES[scaleId];
  const opts = SCALE_OPTIONS[scale.scale];
  const byFunc = {}; // f -> {sum, count}
  Object.keys(scale.functions).forEach((f) => (byFunc[f] = { sum: 0, count: 0 }));

  scale.items.forEach((item, i) => {
    const ans = answers[i];
    if (ans == null || ans === "") return;
    const opt = opts.find((o) => o.v === ans);
    if (!opt || opt.score == null) return; // 해당없음/X 제외
    byFunc[item.f].sum += opt.score;
    byFunc[item.f].count += 1;
  });

  // 기능별 결과 (합계 + 평균)
  const results = Object.keys(scale.functions).map((f) => ({
    f,
    name: scale.functions[f],
    sum: byFunc[f].sum,
    count: byFunc[f].count,
    avg: byFunc[f].count ? byFunc[f].sum / byFunc[f].count : 0,
  }));

  // 순위: 합계 기준 내림차순 (MAS는 평균도 참고하지만 합계로 통일)
  const sorted = [...results].sort((a, b) => b.sum - a.sum);
  const top = sorted[0];
  return { results, sorted, top };
}

// 점수 목록의 순위: 같은 점수는 같은 순위 (동점이면 둘 다 🥇), 모두 0점이면 메달 없음
function scoreRank(list, r) {
  const v = Number(r.sum) || 0;
  return 1 + (list || []).filter((x) => (Number(x.sum) || 0) > v).length;
}
function rankLabel(list, r) {
  const max = Math.max(0, ...(list || []).map((x) => Number(x.sum) || 0));
  const rk = scoreRank(list, r);
  return { top: max > 0 && rk === 1, text: max > 0 && rk === 1 ? "🥇 " : `${rk}. ` };
}

// 평가 한 건의 "추정 주요 기능" 표시: 모두 0점이면 판정 불가, 1위가 동점이면 함께 표시
function asmtTopInfo(a) {
  const res = (a && a.results) || [];
  const top = a && a.top;
  if (!top) return { label: "판정 불가", note: "결과 없음", zero: true };
  const maxSum = res.length ? Math.max(...res.map((r) => Number(r.sum) || 0)) : (Number(top.sum) || 0);
  if (maxSum <= 0) return { label: "판정 불가", note: "모든 기능 0점", zero: true };
  const tied = res.filter((r) => (Number(r.sum) || 0) === maxSum);
  if (tied.length > 1) return { label: tied.map((r) => r.name).join(" · "), note: `동점 · 각 ${maxSum}점`, tie: true };
  return { label: top.name, note: `합계 ${top.sum}점`, zero: false };
}

// ══════════════════════════════════════════════
//  기능 통합 매핑 + 중재 라이브러리 (템플릿 기반)
//  세 척도의 개별 기능 → 4대 공통기능으로 수렴
// ══════════════════════════════════════════════
// 공통기능: attention(관심) / escape(회피) / sensory(감각·자동) / tangible(획득) / physical(신체·통증)
const FUNC_UNIFY = {
  // FAST
  // FAST 1~4번(사회적 정적강화)은 임상 채점대로 '관심·선호물'을 구분하지 않으므로 두 기능에 똑같이 넣는다
  social_pos: ["attention", "tangible"], social_neg: "escape", auto_pos: "sensory", auto_neg: "physical",
  // QABF
  attention: "attention", escape: "escape", nonsocial: "sensory", physical: "physical", tangible: "tangible",
  // MAS
  sensory: "sensory",
  // (attention/escape/tangible 은 위와 키 공유)
};
const UNIFIED_FUNC_NAME = {
  attention: "관심 끌기 (사회적 정적강화)",
  escape: "회피·도피 (사회적 부적강화)",
  sensory: "감각 자극 (자동강화)",
  tangible: "선호물 획득 (물질적 강화)",
  physical: "신체적 불편·통증 (자동 부적강화)",
};

// 기능 계층 라벨/색상 (1차/2차/별도)
const TIER_LABEL = { primary: "1차 기능", secondary: "2차 기능", tertiary: "별도 기능", minor: "경미" };
const TIER_COLOR = { primary: "#D4728A", secondary: "#E89AAC", tertiary: "#8AA9D6", minor: "#C9BCC0" };

// 기능별 한 줄 가설 (계층 표시용)
const FUNC_HYPOTHESIS_SHORT = {
  attention: "관심이 부족할 때 관심을 얻으려는 동기",
  escape: "비선호 활동·요구에서 벗어나려는 동기",
  sensory: "특정 감각 자극 자체가 주는 만족을 추구하는 동기",
  tangible: "원하는 물건·활동을 얻으려는 동기",
  physical: "아프거나 불편한 상태에서 벗어나려는 동기(의학적 원인 우선 확인)",
};

// 행동의 의미 서술 (임상적 재해석)
function FUNC_MEANING(func, name, target, setting, teen = false) {
  const who = displayName(name, teen);
  const base = {
    attention: `${who}의 도전적 행동은 "나에게 관심을 주세요"라는 의사를 적절한 방식으로 전달하지 못해 대신 쓰게 된, 학습된 의사소통 수단으로 보인다.`,
    escape: `${who}의 도전적 행동은 "이 활동을 하고 싶지 않다"는 거절·회피 의사를 적절한 방식으로 전달하지 못해 대신 쓰게 된, 학습된 의사소통 수단으로 보인다.`,
    sensory: `${who}의 도전적 행동은 행동 자체가 주는 감각으로 유지되는 것으로 보여, 비슷한 감각을 주는 대체 활동으로 바꿔 주는 것이 중심이 된다.`,
    tangible: `${who}의 도전적 행동은 "그것을 갖고 싶다·하고 싶다"는 요구를 적절한 방식으로 전달하지 못해 대신 쓰게 된, 학습된 의사소통 수단으로 보인다.`,
  };
  // 감각·통증은 주 기능 상자와 같은 말이 되므로 따로 쓰지 않는다 (2026-12-09)
  if (func === "physical" || func === "sensory") return "";
  return base[func] || base.escape; // 끝의 상투 문장은 뺌 (원장 결정 2026-12-08)
}


// ── 위기 대처·안전 수칙 (고정 문구 — AI를 거치지 않음, 모든 BIP에 들어감) ──
// 2026-12-01 원장 승인: 자해 순간 쿠션·매트 보호(몸을 잡지 않음), 학교는 다칠 위험이 큰 순간의 짧은 막기만 학교 지침에 따라. 그 밖의 신체 개입은 원장 지침이 정해질 때까지 넣지 않음.
const CRISIS_SAFETY = {
  center: {
    crisis: [
      "표적행동이 평소 강도로 나타나면 4번 계획을 따르고, 아동 자신이나 다른 사람이 크게 다쳤거나 다칠 위험이 클 때(평소보다 세게 머리를 박거나 건물 밖으로 나가는 경우 포함)는 아래 절차를 따른다.", // 원장 결정 2026-12-09
      // 2026-12-02 검토(행동중재위원 2명): 공격이 있을 때 다른 아동 대피가 늦어지지 않게 둘째 항목으로
      "같은 공간의 다른 아동을 안전한 곳으로 옮기고, 혼자 대응하지 않고 다른 치료사를 부른다. 다칠 위험이 큰 순간에 짧게 막거나 떼어 놓는 것은 미리 정하지 않았어도 안전 확보로 할 수 있으나, 목·가슴·배를 누르거나 엎드린 자세로 누르지 않으며 사후에 원장에게 보고한다.", // 원장 결정 2026-12-09
      "주변의 위험한 물건을 치우고, 공격·던지기가 있으면 아동과 거리를 확보하며, 자해가 있으면 아래 안전 수칙의 '자해가 있을 때' 방법으로 보호한다. 자해와 공격이 함께 있으면 다른 치료사가 올 때까지 혼자 다가가지 않으며, 기다리는 동안에는 쿠션·매트를 밀어 주는 등 거리를 둔 채 보호하고, 함께 다가갈 때는 쿠션 등을 몸 앞에 들어 자신을 보호하고, 머리를 부딪치는 자해이면 그쪽(바닥·벽)에 쿠션·매트를 대어 준다. 요구·지시를 멈추고 짧고 낮은 목소리로 안내하며, 그 밖의 신체 개입은 담당 BCBA가 보호자 동의를 받아 미리 정한 범위에서만 한다. 진정된 뒤에는 중단했던 요구가 있었다면 미리 정해 둔 최소 분량으로 다시 제시해 위기 대응이 요구 회피가 되지 않게 한다. 다만 통증·신체 불편이 의심되면 다시 제시하지 않고 원인 확인을 우선한다.",
      "부상이 심하면 먼저 119에 연락하고 안내에 따라 응급처치하며, 가벼운 부상은 응급처치를 하고, 부상이 있거나 위기 행동이 일어난 날에는 당일 보호자에게 알린다.",
      "진정된 뒤 ABC 기록에 실제 강도대로 남기고 당일 원장에게 보고한다.",
    ],
    safety: [
      "소거 절차를 쓸 때: 소거 초기에는 행동이 일시적으로 심해질 수 있으므로, 자해·공격·던지기가 있는 경우에는 소거를 단독으로 쓰지 않고 적용 여부를 먼저 정한다. 행동이 위험 수준으로 올라가면 위기 대처 절차를 따른다.",
      "자해가 있을 때: 행동이 일어나는 동안에는 몸을 붙잡지 않는 범위에서 쿠션·매트를 대어 머리와 몸을 보호한다. 피가 많이 나면 진정을 기다리지 않고 바로 눌러 지혈하며, 그 밖의 상처는 진정된 뒤 확인해 필요하면 응급처치한다. 머리를 세게 때리거나 부딪친 뒤 잠깐이라도 의식을 잃었거나, 토하거나, 평소보다 처지고 졸려 하거나, 경련·걸음 이상이 보이거나, 귀·코에서 피나 맑은 물이 나오면, 또는 상처가 깊거나 눌러도 피가 멈추지 않으면 즉시 119에 연락한다. 머리를 부딪친 날은 하원 때까지 상태를 살피고 보호자에게도 집에서 같은 신호를 살피도록 알리며, 상처가 반복되면 의료 확인을 권한다. 감각 소거·차단 같은 절차는 적용 여부를 먼저 정한 뒤에만 적용한다.",
      "공격·던지기가 있을 때: 던질 수 있는 물건을 손 닿지 않는 곳에 두고 다른 사람과 거리를 확보해 안전을 먼저 지킨다. 행동 뒤의 대응은 4번 계획을 따른다.",
    ],
  },
  school: {
    crisis: [
      "표적행동이 평소 강도로 나타나면 4번 계획을 따르고, 학생 자신이나 다른 사람이 크게 다쳤거나 다칠 위험이 클 때(평소보다 세게 머리를 박거나 학교 밖으로 나가는 경우 포함)는 아래 절차를 따른다.", // 원장 결정 2026-12-09
      // 2026-12-01 원장 승인: 학교에서 급할 때 읽기 쉽게 ① 즉시 안전 ② 사람·신체 개입 ③ 진정 후 로 나눔
      // 2026-12-02 검토(행동중재위원 2명): 또래 이동을 둘째 항목으로
      "또래를 교실 안의 떨어진 자리로 옮기고, 다른 공간으로 옮겨야 하면 담임이 아닌 다른 교직원이 인솔하며, 출입문은 닫되 잠그지 않고, 위기 중인 학생을 혼자 두지 않는다.",
      "담임 혼자 대응하지 않고 미리 정한 지원 인력(특수교사·보조 인력·옆 반 교사 등)을 부른다. 다칠 위험이 큰 순간에 짧게 막거나 떼어 놓는 것은 안전 확보에 해당하므로 학교 지침에 따르되 목·가슴·배를 누르거나 엎드린 자세로 누르지 않으며, 사후에 관리자와 보호자에게 보고한다. 계획적으로 반복하는 차단·신체 촉구는 PBS 자문위원과 정한 뒤 적용한다.",
      "주변의 위험한 물건을 치우고, 공격·던지기가 있으면 학생과 거리를 확보하며, 자해가 있으면 다치지 않게 보호한다. 자해와 공격이 함께 있으면 지원 인력이 올 때까지 혼자 다가가지 않으며, 기다리는 동안에는 쿠션·매트를 밀어 주는 등 거리를 둔 채 보호하고, 함께 다가갈 때는 쿠션 등을 몸 앞에 들어 자신을 보호하고, 머리를 부딪치는 자해이면 그쪽(바닥·벽)에 쿠션·매트를 대어 준다. 요구·지시를 멈추고 짧고 낮은 목소리로 안내한다.",
      "학교 위기 대응 절차(관리자·보호자·보건교사 연락)를 따르며, 부상이 심하면 즉시 119에 연락한다.",
      "진정된 뒤에는 중단했던 요구가 있었다면 미리 정해 둔 최소 분량으로 다시 제시해 위기 대응이 요구 회피가 되지 않게 한다. 다만 통증·신체 불편이 의심되면 다시 제시하지 않고 원인 확인을 우선한다.",
      "학교 보고 절차를 따르고, 사건 기록(시간·직전 상황·행동·대응·부상 여부)을 PBS 자문위원과 공유한다.",
    ],
    safety: [
      "소거 절차를 쓸 때: 소거 초기에는 행동이 일시적으로 심해질 수 있으므로, 자해·공격·던지기가 있는 경우에는 소거를 단독으로 쓰지 않고 PBS 자문위원과 적용 여부를 먼저 정한다. 행동이 위험 수준으로 올라가면 위기 대처 절차를 따른다.",
      "자해가 있을 때: 행동이 일어나는 동안에는 몸을 붙잡지 않는 범위에서 쿠션 등을 대어 머리와 몸을 보호한다. 피가 많이 나면 진정을 기다리지 않고 바로 눌러 지혈하며, 그 밖의 상처는 진정된 뒤 확인해 필요하면 응급처치하고 보건교사에게 확인을 요청한다. 머리를 세게 때리거나 부딪친 뒤 잠깐이라도 의식을 잃었거나, 토하거나, 평소보다 처지고 졸려 하거나, 경련·걸음 이상이 보이거나, 귀·코에서 피나 맑은 물이 나오면, 또는 상처가 깊거나 눌러도 피가 멈추지 않으면 즉시 119에 연락한다. 머리를 부딪친 날은 하교 때까지 상태를 살피고 보호자에게도 집에서 같은 신호를 살피도록 알리며, 상처가 반복되면 의료 확인을 권한다. 감각 소거·차단 같은 절차는 PBS 자문위원 확인 후에만 적용한다.",
      "공격·던지기가 있을 때: 던질 수 있는 물건을 손 닿지 않는 곳에 두고 다른 사람과 거리를 확보한다. 행동 뒤의 대응은 4번 계획을 따르되, 신체 개입은 PBS 자문위원과 정한 방법을 따른다.",
    ],
  },
  parent: [
    "크게 다쳤다면 먼저 119에 연락하시고, 행동이 갑자기 심해지거나 다칠 위험이 커졌다면 센터에도 알려 주시면 계획에 함께 반영하겠습니다.",
    "자해 행동이 나오는 동안에는 몸을 붙잡기보다 베개나 쿠션을 대어 머리와 몸을 보호하는 편이 좋습니다. 아이가 자기 몸을 다치게 했다면 먼저 상처를 확인하시고, 머리를 세게 때리거나 부딪친 뒤 잠깐이라도 정신을 잃었거나, 토하거나, 평소보다 처지고 졸려 하거나, 경련이 있거나, 걸음이 평소와 다르거나, 귀나 코에서 피나 맑은 물이 나오거나, 평소와 달리 달래지지 않을 만큼 보채면 바로 119에 연락하시면 됩니다. 그런 모습이 없어도 그날과 다음 날까지는 자주 살펴보시고, 나중에라도 이런 모습이 보이면 그때 바로 119에 연락하시는 것이 적절합니다. 피가 나면 깨끗한 천으로 꾹 눌러 지혈하시고, 상처가 깊거나 눌러도 피가 멈추지 않으면 119에 연락하시며, 상처가 반복되면 병원 진료를 받으신 뒤 센터에 알리시면 됩니다.",
    "남을 때리거나 밀치거나 물건을 던지거나 엎는 행동이 있을 때는 다른 가족이나 주변 사람이 다치지 않게 거리를 두시고, 위험한 물건은 미리 치워 두시는 편이 좋습니다. 자해와 때리기가 함께 나오면 가능하면 혼자 다가가지 마시고, 집에 있는 다른 어른을 먼저 부르시면서 형제자매가 있으면 다른 방으로 데려가시는 편이 좋고, 다른 어른이 없으면 거리를 둔 채 쿠션을 밀어 주며 보호하시면 됩니다. 다가가야 할 때는 부모님 몸 앞을 쿠션으로 막으시고, 머리를 부딪치는 자해라면 그 바닥이나 벽 쪽에 쿠션을 대어 주시면 됩니다.",
  ],
};
// 뛰쳐나가기(이탈)가 표적행동이면 안전 수칙에 이탈 항목을 더한다 (flags.elope)
const ELOPE_SAFETY = {
  center: "뛰쳐나가기(이탈)가 있을 때: 담당 치료사가 따라가는 동안 남은 아동은 다른 직원이 맡으며, 출입문 관리와 하원·이동 때의 동선·인솔을 미리 정한다. 시야에서 놓치면 즉시 원장과 보호자에게 알리고, 센터 밖으로 나간 것을 봤거나 센터 안에서 바로 찾지 못하면 한 사람은 물가·찻길·주차장부터 찾고 다른 사람은 동시에 112에 신고한다.",
  school: "뛰쳐나가기(이탈)가 있을 때: 미리 정한 지원 인력이 따라가는 동안 담임은 학급에 남아 즉시 연락하며, 출입문 관리와 이동 시간의 동선·인솔을 미리 정한다. 지원 인력이 곧바로 오지 못할 때 누가 따라갈지(예: 옆 반 교사가 학급을 맡는 방식)도 미리 정한다. 시야에서 놓치거나 학교 밖으로 나가면 바로 관리자·보호자에게 알리고 학교 위기 대응 절차를 따르며, 학교 밖으로 나간 것을 봤거나 학교 안에서 바로 찾지 못하면 한 사람은 물가·찻길·주차장부터 찾고 동시에 다른 사람이 112에 신고한다.",
  // 관심 기능이 있으면 따라가는 것 자체가 관심이 되지 않게 (원장 승인 2026-12-01)
  attn: "관심 기능이 있으므로, 따라갈 때는 말·눈맞춤·표정 반응을 최소화하고 데려온 뒤에는 짧고 담담하게 하던 활동으로 이끈다. 계단·차도·출입문 밖처럼 다칠 수 있는 곳으로 향하면 반응을 줄이기보다 먼저 불러 멈추게 한다.",
  // 회피 기능이 있으면 이탈이 과제 회피 수단이 되지 않게 (원장 승인 2026-12-01)
  esc: "회피 기능이 있으므로, 데려온 뒤에는 하던 과제를 미리 정해 둔 최소 분량이라도 이어 가게 해 이탈이 과제 회피 수단이 되지 않게 한다.",
  // 관심 문장 바로 뒤에 올 때 '데려온 뒤에는'이 두 번 나오지 않게 (원장 승인 2026-12-01)
  escAfterAttn: "회피 기능도 있으므로, 데려온 뒤 하던 과제를 미리 정해 둔 최소 분량이라도 이어 가게 해 이탈이 과제 회피 수단이 되지 않게 한다.",
  // 통증 신호(1차·2차 신체, 통증 점수 높음)가 있으면 끝에 붙인다 (원장 승인 2026-12-01)
  pain: "다만 통증·신체 불편이 의심되면 원인 확인을 우선한다.",
  parent: "밖으로 뛰어나가는 일이 있으면 현관 잠금장치를 쓰시고, 외출할 때는 손을 잡고 이동하시는 편이 좋습니다. 어디 있는지 모르면 지체하지 마시고 112에 신고하시면서 물가·찻길·주차장부터 살피시고, 그다음 센터에도 알려 주시면 됩니다.",
  // 중·고등학생 (원장 승인 2026-11-15)
  parentTeen: "말없이 밖으로 나가는 일이 있으면, 나갈 때 어디에 가는지 알리는 방법과 연락 방법을 미리 함께 정해 두시는 편이 좋습니다. 혼자 밖에 다니기 어려운 아이라면 현관 잠금장치를 쓰시고, 그래도 아이가 나가면 바로 따라가시되 억지로 끌기보다 곁에서 눈을 떼지 않으시고, 데려오기 어려우면 112에 도움을 요청하시면 됩니다. 연락이 닿지 않거나 어디 있는지 모르면 지체하지 마시고 112에 신고하신 뒤 센터에도 알려 주시면 됩니다.",
};
// 자해 종류별 '자해가 있을 때' 문장 (원장 결정 2026-12-08): 머리 박기·때리기는 기존 문장, 손 깨물기·귀 때리기는 따로
const SIB_KIND_SAFETY = {
  bite: {
    center: "자해가 있을 때: 씹기 도구(삼킬 수 없을 만큼 크고 잘 부서지지 않는 것)는 평소 손 닿는 곳에 두고, 손등을 깨물기 시작하면 손 가까이 내밀어 바꿔 쓰게 하며, 손을 떼어 내는 등 신체로 막는 방법이나 감각 소거·차단 같은 절차는 평소에는 담당 BCBA가 보호자 동의를 받아 적용 여부를 먼저 정한 뒤에만 쓴다(다칠 위험이 큰 순간의 짧은 보호는 위기 절차를 따름). 매 회기 손등·손가락의 상처·붓기를 확인해 기록하며, 피부가 벗겨지면 흐르는 물로 씻고 덮어 둔 뒤 당일 보호자에게 알리고, 붉은 기운이 번지거나 붓고 뜨겁거나 고름이 나거나 몸에 열이 나면 당일 진료를 권한다.",
    school: "자해가 있을 때: 씹기 도구(삼킬 수 없을 만큼 크고 잘 부서지지 않는 것)는 평소 손 닿는 곳에 두고, 손등을 깨물기 시작하면 손 가까이 내밀어 바꿔 쓰게 하며, 손을 떼어 내는 등 신체로 막는 방법이나 감각 소거·차단 같은 절차는 평소에는 PBS 자문위원과 먼저 정한 뒤에만 쓴다(다칠 위험이 큰 순간의 짧은 보호는 위기 절차를 따름). 손등·손가락의 상처·붓기를 확인해 피부가 벗겨지면 흐르는 물로 씻고 덮어 둔 뒤 보건교사에게 확인을 요청하며, 당일 보호자에게 알리고, 붉은 기운이 번지거나 붓고 뜨겁거나 고름이 나거나 몸에 열이 나면 당일 진료를 권한다.",
    parent: "센터와 정한 씹기 도구(삼킬 수 없을 만큼 크고 잘 부서지지 않는 것)를 평소 손 닿는 곳에 두시고, 손을 깨물려 하면 손 가까이 내밀어 대신 씹게 하시면 됩니다. 손등 피부가 벗겨지면 흐르는 물과 비누로 씻어 깨끗하게 덮어 두시고, 붉은 기운이 번지거나, 붓고 만지면 뜨겁거나, 고름·진물이 나거나, 열이 나면 당일 병원 진료를 받으시는 편이 좋습니다.",
  },
  ear: {
    center: "자해가 있을 때: 때리는 힘이 세면 귀 옆에 부드러운 물건을 대어 충격을 줄인다. 진정된 뒤 귀의 붓기·진물·출혈과 소리 반응 변화를 확인하고, 이상이 있으면 귀에 면봉 등 아무것도 넣지 않게 하고 그날 보호자에게 알려 당일 이비인후과 진료를 권하며, 어지러움·비틀거림·구토가 함께 있으면 119에 연락한다. 감각 소거·차단 같은 절차는 적용 여부를 먼저 정한 뒤에만 적용한다.",
    school: "자해가 있을 때: 때리는 힘이 세면 귀 옆에 부드러운 물건을 대어 충격을 줄이며, 그 밖의 신체 개입은 PBS 자문위원과 정한 범위에서만 한다. 진정된 뒤 귀의 붓기·진물·출혈과 소리 반응 변화를 보건교사와 함께 확인하고, 이상이 있으면 귀에 면봉 등 아무것도 넣지 않게 하고 그날 보호자에게 알려 당일 이비인후과 진료를 권하며, 어지러움·비틀거림·구토가 함께 있으면 119에 연락한다. 감각 소거·차단 같은 절차는 PBS 자문위원 확인 후에만 적용한다.",
    parent: "귀를 세게 때리면 귀 옆에 부드러운 물건을 대어 충격을 줄여 주시면 됩니다. 귀에서 피나 진물이 나거나, 귓바퀴가 붓거나, 소리에 반응이 줄어들면 귀에 면봉·물·약을 넣지 마시고 당일 이비인후과 진료를 받으시는 편이 좋고, 어지러워 비틀거리거나 토하면 바로 119에 연락하시면 됩니다.",
  },
};
function sibKindOf(text) {
  const t = String(text || "");
  const head = /((머리|이마|뒤통수)[^.,]{0,12}(박|부딪|찧|때리|때림|치|쳐|쿵)|헤드\s*뱅|(벽|바닥|책상|문)에\s*(머리|이마))/.test(t);
  const other = new RegExp(PERSON).test(t); // 남을 무는 경우 등은 종류를 정하지 않음
  const bite = !other && /((손|손등|손가락|손목|팔|팔뚝|입술)[^.,]{0,10}(깨물|깨묾|물어|물기|물음|무는|문다|뜯)|(손|손등|손가락|주먹|팔)\S*\s*(을|를)?\s*입에\s*넣)/.test(t);
  const ear = /귀(?!찮)[^.,]{0,12}(때리|때림|치|쳐|두드)/.test(t);
  const n = [head, bite, ear].filter(Boolean).length;
  return n !== 1 ? "" : bite ? "bite" : ear ? "ear" : "head";
}
// 위기 칸에서 짧게 끊긴 두 문장을 잇는다 (2026-12-09 검토)
function crisisExample(t, f) {
  const head = f.harmful && f.sib !== false && f.sibKind === "head", out = !!f.elope;
  return t.replace(/\(평소보다 세게 머리를 박거나 (건물|학교) 밖으로 나가는 경우 포함\)/, (m, w) => head && out ? m : head ? "(평소보다 세게 머리를 박거나 때리는 경우 포함)" : out ? "(" + w + " 밖으로 나가는 경우 포함)" : "");
}
function joinCrisis(t) {
  return t.replace(/(치운|보호한|확보한)다\. 요구·지시를 멈추고/, (m, a) => ({ 치운: "치우고", 보호한: "보호하고", 확보한: "확보하고" })[a] + ", 요구·지시를 멈춘 채");
}
function crisisSafetyFor(setting, flags) {
  const school = setting === "school" || setting === "pbs";
  const raw = school ? CRISIS_SAFETY.school : CRISIS_SAFETY.center;
  const f = flags || {};
  let crisis = raw.crisis, safety = raw.safety;
  // 통증이 의심되는 아이(1차·2차 신체, 통증 점수 높음): 진정 뒤 몸 상태부터 확인 (원장 승인 2026-12-01)
  if (f.noExt || f.painFirst) crisis = crisis.map((t) => t.replace(/진정된 뒤에는 중단했던 요구가[^.]*\. 다만 통증[^.]*\./, f.noExt
    // 1차가 신체·통증이면 가설 자체가 통증이므로 요구를 다시 제시하지 않는다 (원장 승인 2026-12-01)
    ? "진정된 뒤에는 요구를 다시 제시하지 않고, 먼저 " + (school ? "보건교사와 함께 " : "") + "통증·신체 불편 여부와 원인을 확인한다."
    : "진정된 뒤에는 먼저 " + (school ? "보건교사와 함께 " : "") + "통증·신체 불편 여부를 확인해, 통증이 의심되면 요구를 다시 제시하지 않고 원인 확인을 우선하며, 통증이 의심되지 않고 중단했던 요구가 있었다면 미리 정해 둔 최소 분량으로 다시 제시한다."));
  // 자해·공격이면 다시 제시하는 방식도 원장(PBS 자문위원)과 정한 대로 — 4번 ※와 맞춤 (원장 승인 2026-12-01)
  // 자해+회피+통증: 4번과 맞춰 진료 확인 전에는 다시 제시하지 않음 (원장 결정 2026-12-08)
  const sibEscPain = false; // 2026-12-09: 통증 징후 기준으로 바꿔 위기 칸 원래 문장(통증 의심 시 다시 제시 안 함)과 같아짐
  // 센터는 앞 문장의 '미리 정해 둔 최소 분량'과 겹치므로 붙이지 않음, 학교는 정하는 사람만 덧붙임 (2026-12-08)
  const harmRe = " 다시 제시하는 방식은 PBS 자문위원과 정한 대로 한다.";
  if (f.harmful && !f.noExt && school && !sibEscPain && f.esc) crisis = crisis.map((t) => /다시 제시/.test(t) ? t + harmRe : t);
  // 회피 기능이 없으면 '요구를 다시 제시해 요구 회피가 되지 않게'는 맞지 않으므로 바꾼다 (2026-12-09)
  if (flags && !f.esc) crisis = crisis.map((t) => t
    .replace(/진정된 뒤에는 중단했던 요구가[^.]*\. 다만 통증[^.]*\./, "진정된 뒤에는 하던 활동으로 짧게 안내하며, 통증·신체 불편이 의심되면 원인 확인을 우선한다.")
    .replace(/진정된 뒤에는 먼저 ((보건교사와 함께 )?)통증·신체 불편 여부를 확인해, 통증이 의심되면 요구를 다시 제시하지 않고 원인 확인을 우선하며, 통증이 의심되지 않고 중단했던 요구가 있었다면 미리 정해 둔 최소 분량으로 다시 제시한다\./, "진정된 뒤에는 먼저 $1통증·신체 불편 여부를 확인해, 통증이 의심되면 원인 확인을 우선하고, 그렇지 않으면 하던 활동으로 짧게 안내한다."));
  // 감각 기능이 없으면 '감각 소거·차단' 문장을 뺀다 (원장 승인 2026-12-01)
  if (!f.sens) safety = safety.map((t) => t.replace(/\s*감각 소거·차단 같은 절차는[^.]*\./, ""));
  // 1차가 신체·통증이면 소거를 쓰지 않으므로 '소거 절차를 쓸 때' 줄, '감각 소거·차단…', '원하는 것을 주지 않되'를 뺀다 (원장 승인 2026-12-01)
  if (f.noExt) safety = safety.filter((t) => !/^소거 절차를 쓸 때/.test(t))
    .map((t) => t.replace(/\s*감각 소거·차단 같은 절차는[^.]*\./, "").replace(/ 행동 뒤의 대응은 4번 계획[^.]*\./, ""));
  // (2026-12-02 검토 3명: 자해·공격 문서에도 '소거를 단독으로 쓰지 않는다'를 그대로 둔다)
  // 표적행동이 자해·공격이 아니면 '자해가 있을 때'·'공격·던지기가 있을 때' 줄 대신 새로 나오면 보고하는 한 줄 (원장 승인 2026-12-08)
  if (flags && !f.harmful) {
    safety = [...safety.filter((t) => !/^(자해가 있을 때|공격·던지기가 있을 때):/.test(t)),
      school ? "자해·공격·던지기가 새로 나타나면 학교 보고 절차에 따라 알리고 안전 수칙과 대응을 PBS 자문위원과 다시 정한다."
        : "자해·공격·던지기가 새로 나타나면 당일 원장에게 보고하고 안전 수칙과 대응을 함께 다시 정한다."];
    crisis = crisis.map((t) => t.replace(/주변의 위험한 물건을 치우고, 공격·던지기가 있으면 (아동|학생)과 거리를 확보하며, 자해가 있으면 [^.]*\./, "주변의 위험한 물건을 치운다.")
.replace("안내하며, 그 밖의 신체 개입은 담당 BCBA가 보호자 동의를 받아 미리 정한 범위에서만 한다.", "안내한다.").replace(/ 자해와 공격이 함께 있으면[^.]*\./, "")); // 해당 없는 조건 빼기 (2026-12-09)
    safety = safety.map((t) => t.replace(/, 자해·공격·던지기가 있는 경우에는 소거를 단독으로 쓰지 않고 [^.]*정한다\. 행동이/, ", 행동이")); // 해당 없는 아이에게는 빼기 (2026-12-08)
  }
  // 자기 몸에만 하면 자해 문장만, 남·물건에만 하면 공격 문장만 (원장 승인 2026-12-08)
  if (f.harmful && f.sib !== undefined && f.aggr !== undefined && !(f.sib && f.aggr)) {
    safety = safety.filter((t) => f.sib ? !/^공격·던지기가 있을 때:/.test(t) : !/^자해가 있을 때:/.test(t));
    crisis = crisis.map((t) => f.sib
      ? t.replace(/공격·던지기가 있으면 (아동|학생)과 거리를 확보하며, 자해가 있으면/, "자해가 있으면").replace(/ 자해와 공격이 함께 있으면[^.]*\./, "")
      : t.replace(/, 자해가 있으면 [^.]*보호한다\./, (m) => "한다.").replace("거리를 확보하며한다.", "거리를 확보한다.").replace(/ 자해와 공격이 함께 있으면[^.]*\./, ""));
  }
  if (f.harmful) safety = safety.map((t) => t.replace(/, 자해·공격·던지기가 있는 경우에는 소거를 단독으로 쓰지 않고 [^.]*정한다\. 행동이/, ", 행동이").replace(/\s*감각 소거·차단 같은 절차는[^.]*\./, "")); // 4번 ※와 겹침 (2026-12-09)
  if (school && f.sens && !f.esc && !f.attn) safety = safety.filter((t) => !/^소거 절차를 쓸 때:/.test(t)); // 학교 감각은 4번에 소거가 없음
  if (f.harmful && f.sibKind && SIB_KIND_SAFETY[f.sibKind]) {
    const line = SIB_KIND_SAFETY[f.sibKind][school ? "school" : "center"];
    // 감각 소거는 4번 ※에서 정하므로 여기서는 신체 개입만 (되풀이 줄임·문장 깨짐 고침, 2026-12-09)
    const line2 = f.sibKind === "bite" && !f.sens ? line.replace("평소 손 닿는 곳에 두고, 손등을 깨물기 시작하면 손 가까이 내밀어 바꿔 쓰게 하며,", "평소 손 닿는 곳에 두어 스스로 바꿔 쓰게 하되, 깨물기 시작한 순간에는 건네지 않으며(관심·물건이 따라오지 않게),") : line;
    safety = safety.map((t) => /^자해가 있을 때:/.test(t) ? line2.replace("방법이나 감각 소거·차단 같은 절차는", "방법은").replace(/\s*감각 소거·차단 같은 절차는[^.]*\./, "") : t);
  }
  if (school && f.classType === "특수") crisis = crisis.map((t) => t.replace("지원 인력(특수교사·보조 인력·옆 반 교사 등)", "지원 인력(보조 인력·옆 반 교사 등)")); // 원장 결정 2026-12-09
  if (f.tan && f.teen && !f.foodOnly) crisis = crisis.map((t) => /^진정된 뒤 ABC 기록|^학교 보고 절차를 따르고/.test(t) ? "걷은 물건은 진정됐다고 앞당겨 돌려주지 않고 미리 약속한 시각에 돌려준다. " + t : t); // 원장 결정 2026-12-09
  if (f.harmful && (f.sibKind === "head" || f.face)) safety = safety.map((t) => /^자해가 있을 때:/.test(t) ? t + " 머리·얼굴을 반복해 때리거나 박으면 눈이 다칠 수 있으므로 보호자에게 안과 검진도 함께 권한다." : t); // 원장 결정 2026-12-09
  if (f.harmful && f.aggr && f.throwObj === false) crisis = crisis.map((t) => t.replace("공격·던지기가 있으면", "공격이 있으면"));
  // 공격 줄 안에 합쳐 넣는다 (따로 줄을 만들면 같은 말이 겹침)
  if (f.harmful && f.aggr) safety = safety.map((t) => !/^공격·던지기가 있을 때:/.test(t) ? t : t
    .replace(/^공격·던지기가 있을 때:/, f.throwObj ? "공격·던지기가 있을 때:" : "공격이 있을 때:")
    .replace("던질 수 있는 물건을 손 닿지 않는 곳에 두고 다른 사람과", f.throwObj ? "던지거나 엎을 수 있는 물건은 미리 정리해 두고 다른 사람과" : f.throwObj === false ? "다른 사람과" : "던질 수 있는 물건을 손 닿지 않는 곳에 두고 다른 사람과")
    .replace(/ 행동 뒤의 대응은/, f.adultAggr ? " " + (f.grab || f.tan ? "물건을 돌려받거나 요구를 하는" : f.esc ? "과제를 요구하는" : "가까이 있는") + " 어른은 팔 길이만큼 떨어져 서고, 밀치거나 때리려 하면 한 걸음 물러선다. 행동 뒤의 대응은" : " 행동 뒤의 대응은"));
  // 자해와 회피가 함께 있고 통증이 의심되면 다시 제시 여부는 4번의 통증 징후 기준 하나로 (되풀이 줄임, 2026-12-09)
  if (f.harmful && f.sib && f.esc && f.painFirst && !f.noExt) crisis = crisis.map((t) => t.replace(/진정된 뒤에는 먼저 ((보건교사와 함께 )?)통증·신체 불편 여부를 확인해[^.]*\.( 다시 제시하는 방식은 PBS 자문위원과 정한 대로 한다\.)?/, "진정된 뒤에는 먼저 $1몸 상태를 확인하고, 요구를 다시 제시할지는 4번의 통증 확인 기준을 따른다."));
  if (!f.elope) return { crisis: crisis.map(joinCrisis).map((t) => crisisExample(t, f)), safety };
  // 이탈 아이에게는 '거리 확보'가 놓치는 쪽으로 읽히지 않게 덧붙인다
  // 따라가기는 4번 첫 줄에 있으므로 위기 칸에는 덧붙이지 않는다 (2026-12-09)
  const el = (school ? ELOPE_SAFETY.school : ELOPE_SAFETY.center); // 데려온 뒤의 대응은 4번 첫 줄에만 (2026-12-09)
  return { crisis: crisis.map(joinCrisis).map((t) => crisisExample(t, f)), safety: [...safety, el] };
}

// 부모님용: 처음엔 더 심해질 수 있음 (원장 승인 2026-12-01)
const PARENT_BURST = {
  escape: "할 일을 거두지 않고 이어 가게 하면 처음에는 문제행동이 잠시 더 심해질 수 있으나, 이때 물러서면 더 심하게 해야 피할 수 있다고 배우게 되므로 흔들리지 않고 일관되게 대응하시면 됩니다.", // 반응1과 같은 말 되풀이 줄임 (2026-12-09)
  tangible: "이 행동에 원하는 것을 주지 않으면 처음에는 문제행동이 잠시 더 심해질 수 있으나, 그때 원하는 것을 주시면 더 심하게 해야 얻는다고 배우게 되므로 흔들리지 않고 일관되게 대응하시면 됩니다.",
};
const PARENT_ESC_R0 = "문제행동이 나왔다고 과제를 거두시면 \"이렇게 하면 안 해도 되는구나\"를 배우게 되므로, 행동이 나온 직후에는 양을 줄여 주기보다 말이나 시범으로 도와주시면서 마무리하게 하시는 편이 좋습니다. 다만 몸을 잡고 억지로 시키지는 마시고, 양을 줄이려면 시작하기 전에 미리 정해 두시면 됩니다.";
// 2차 기능으로 붙을 때의 부모님용 문장: 가르치기와 '그렇게 표현하면 바로 들어주기'를 한 문장으로 (원장 승인 2026-12-01)
const PARENT_SEC = {
  teach: {
    attention: "관심이 필요할 때 \"봐 주세요\"라고 말하거나 '봐 주세요' 카드를 건네는 것처럼 적절히 표현하는 방법도 함께 가르치시면 되는데, 그렇게 표현하면 부모님이 하시던 일을 멈추고 바로 반응해 주시는 편이 좋습니다.",
    escape: "\"쉬고 싶어요\", \"도와주세요\"를 말이나 카드로 표현하는 것도 함께 가르치시면 되는데, 그렇게 표현하면 바로 짧게 쉬게 하거나 도와주시는 편이 좋습니다.",
    tangible: "그림 카드를 건네거나 \"주세요\"라고 말하는 것처럼 원하는 것을 적절히 요청하는 방법도 함께 가르치시면 되는데, 그렇게 요청하면 바로 들어주시고, 익숙해지면 \"이따가 줄게\"라고 말하고 조금씩 기다리게 하시면 됩니다.",
    sensory: "문제행동 대신 비슷한 느낌을 주는 도구를 쓰는 방법도 함께 가르치시면 되는데, 어떤 도구가 맞을지는 센터와 함께 정하시고, 아이가 요청하면 정해진 자리에서 쓰게 하시는 편이 좋습니다.",
    physical: "\"아파요\"를 말이나 몸짓으로 알리는 방법도 함께 가르치시면 되는데, 그렇게 알리면 바로 살펴봐 주시는 편이 좋습니다.",
  },
  prevent: {
    tangible: "원하는 물건을 언제 가질 수 있는지 타이머나 '지금-다음' 카드로 눈에 보이게 하시면 됩니다.",
    physical: "아파서 하는 행동일 수도 있으므로, 먼저 병원 진료로 아픈 곳이 없는지 확인하시고 그동안 아래 방법도 함께 하시면 됩니다.",
  },
};
// 부모님용 쉬운 버전 — 전문용어 없이, 예시 풍부. 문장 끝은 "~해 주세요"만 반복하지 않고 변주
const PARENT_BIP = {
  attention: {
    why: "아이가 이런 행동을 하는 것은 \"나를 봐 주세요\", \"관심을 가져 주세요\"라는 마음의 표현입니다. 아직 그 마음을 적절한 말이나 행동으로 나타내는 법을 배우지 못해서, 문제행동으로 관심을 얻으려는 것입니다.",
    prevent: [
      "아이가 얌전히 잘 있을 때 먼저 다가가 관심을 주시는 편이 좋습니다. 문제행동이 나오기 전에 미리, 자주(센터와 정한 간격으로) \"잘하고 있구나\" 하고 눈을 맞추며 칭찬하시면 되고, 집안일 중이라면 지나가며 한마디 건네셔도 충분합니다. 다만 문제행동을 한 바로 뒤라면 잠깐 미루셨다가 하시면 됩니다.",
      "관심을 언제 받을 수 있는지 미리 알려 주시면, 아이가 안심하고 기다릴 수 있습니다. 예를 들어 \"이거 다 하면 안아 줄게\"처럼 예고하시면 됩니다.",
      "잘하는 순간을 놓치지 않고 \"혼자서 신발을 신었구나\", \"장난감을 제자리에 두었구나\"처럼 바로, 구체적으로 칭찬하시는 편이 좋습니다.",
      "야단보다 칭찬을 훨씬 많이(4배 이상) 하시는 편이 좋습니다. 아이는 혼나는 것도 관심으로 느끼기 때문에, 야단이 오히려 문제행동을 늘릴 수 있습니다.",
    ],
    teach: [
      "관심이 필요할 때 적절히 표현하는 방법을 가르치시는 편이 좋습니다. 예를 들어 \"봐 주세요\"라고 말하기, '봐 주세요' 카드 건네기 같은 방법이 있습니다.",
      "아이가 바르게 표현하면 부모님이 하시던 일을 멈추고 바로 반응하시는 편이 좋은데, 그래야 아이가 \"이렇게 하면 봐 주시는구나\"를 배웁니다.",
      "바르게 표현하는 것이 익숙해지면 조금씩 기다리는 것도 함께 가르치시면 됩니다. \"잠깐만, 이것만 하고 봐 줄게\"처럼 짧게 시작해서 기다리는 시간을 점차 늘려 가는 것이 적절합니다.",
    ],
    respond: [
      "위험하지 않은 문제행동에는 반응을 최대한 줄이시는 편이 좋습니다. 눈맞춤, 잔소리, 표정 반응을 줄이시면 아이는 그 행동으로는 관심을 얻지 못한다는 것을 배웁니다.",
      "대신 바르게 행동할 때 충분한 관심을 주시면 되는데, 문제행동이 멈춘 그 순간보다는 잠깐 지난 뒤에 나오는 적절한 행동을 칭찬하시는 편이 좋습니다. 멈추자마자 칭찬하시면 \"문제행동을 하고 멈추면 관심을 받는다\"를 배울 수 있기 때문입니다.",
      "그동안 통하던 방법이 더 이상 통하지 않으면 처음에는 문제행동이 잠시 더 심해질 수 있으나, 흔들리지 않고 일관되게 반응하시면 점차 줄어듭니다.",
    ],
  },
  escape: {
    why: "아이가 이런 행동을 하는 것은 \"이거 너무 어려워요\", \"하기 싫어요\", \"그만하고 싶어요\"라는 마음의 표현입니다. 힘든 상황에서 벗어나고 싶지만 그 마음을 적절히 말하는 법을 아직 배우지 못해서, 문제행동으로 표현하는 것입니다.",
    prevent: [
      "과제는 아이 수준에 맞게 조절하시면 됩니다. 너무 어려우면 잘게 나누고, 쉬운 것부터 성공하게 해서 자신감을 먼저 갖게 하시는 편이 좋습니다.",
      "중간중간 쉬는 시간을 미리 넣어 두시면 됩니다. \"세 개 하고 한 번 쉬자\"처럼 정해 두시면 아이가 끝까지 해내기 쉽습니다.",
      "선택할 기회를 주시는 것도 도움이 되는데, \"양치 먼저 할까, 옷 먼저 입을까?\"처럼 아이가 고르게 하면 거부가 줄어듭니다.",
      "무엇을 얼마나 하는지 그림이나 순서표로 보여 주시는 편이 좋습니다. 끝이 보이면(\"먼저 이거, 그다음 이거\") 아이가 훨씬 잘 견딥니다.",
    ],
    teach: [
      "\"쉬고 싶어요\", \"도와주세요\"를 말이나 카드로 표현하도록 가르치시면, 벗어나려는 행동 대신 쉬거나 도움을 청하는 방법을 배우게 됩니다.",
      "아이가 이렇게 표현하면 바로 짧게 쉬게 하거나 도와주시면 되는데, 그래야 \"이렇게 말하면 되는구나\"를 배웁니다.",
      "쉬고 싶다고 알리는 것이 자리 잡으면 참는 것도 함께 가르치시는 것이 적절합니다. \"이거 하나만 더 하고 쉬자\"처럼 아주 조금씩 늘려 가시면 됩니다.",
    ],
    respond: [
      PARENT_ESC_R0,
      "과제에 끝까지 참여하면 바로 칭찬하고 쉬게 하시는 편이 좋습니다.",
      PARENT_BURST.escape,
      "정해진 만큼 하면 좋아하는 활동을 하게 하는 것이 적절한데, \"이거 끝나면 좋아하는 놀이를 하자\"처럼 미리 안내하시면 됩니다.",
    ],
  },
  sensory: {
    why: "아이가 이런 행동을 하는 것은 몸이 원하는 감각(만지는 느낌, 움직이는 느낌, 보는 느낌 등)을 채우려는 것일 수 있습니다. 아이의 몸이 그 자극을 필요로 해서 하는 행동이므로, 누가 보고 있든 없든 비슷하게 나타날 수 있습니다.",
    prevent: [
      "무엇을 보거나 듣거나 만지거나 입에 넣을 때, 또는 몸을 움직일 때 행동이 나오는지 살펴보시고, 그와 비슷한 느낌을 안전하게 주는 도구를 손 닿는 곳에 두시는 편이 좋습니다.",
      "정해진 시간에 미리 감각 놀이를 하게 하시는 편이 좋은데, 오래 앉아 있어야 하는 시간에는 센터와 정한 간격으로 좋아하는 감각 활동을 하면 문제행동으로 자극을 찾을 필요가 줄어듭니다. 다만 문제행동을 한 바로 뒤라면 감각 활동은 잠깐 미루셨다가 하시면 됩니다.",
      "작업치료를 받고 있다면 감각 활동 시간을 정할 때 그 치료 선생님의 의견도 함께 반영하시는 편이 좋습니다.",
      "심심하거나 지루한 시간이 길어지지 않게 하시는 편이 좋은데, 그럴 때 감각을 찾는 행동이 더 나오기 쉽기 때문입니다.",
    ],
    teach: [
      "문제행동 대신 그 행동과 비슷한 감각을 주는 도구를 쓰도록 가르치시는 편이 좋은데, 어떤 도구가 맞을지는 센터와 함께 정하시면 됩니다.",
      "처음에는 손 닿는 곳에 둔 도구를 쓰게 하시고, 익숙해지면 말이나 카드, 몸짓처럼 아이가 할 수 있는 방법으로 달라고 할 때 건네시는 편이 좋습니다.",
    ],
    respond: [
      "아이가 감각 도구를 바르게 요청하거나 사용하면 바로 칭찬하시는 편이 좋은데, 그래야 문제행동 대신 도구를 쓰는 쪽이 낫다는 것을 배웁니다.",
      "문제행동에는 차분하게 반응하시는 편이 좋으며, 가능하면 그 행동이 주는 자극을 안전한 범위에서 줄여 주시면 됩니다. 예를 들어 그 행동으로 나는 소리나 느낌이 덜 생기도록 주변을 바꾸실 수 있습니다. 다만 자기 몸이나 다른 사람을 다치게 하는 행동이라면 이 방법을 쓰기 전에 센터와 먼저 상의하시면 됩니다.",
      "좋아하는 감각 활동도 가끔 종류를 바꾸어 주시는 편이 좋은데, 늘 똑같으면 아이가 금방 싫증을 낼 수 있기 때문입니다.",
    ],
  },
  tangible: {
    why: "아이가 이런 행동을 하는 것은 \"그거 갖고 싶어요\", \"그거 하고 싶어요\"라는 마음의 표현입니다. 원하는 것을 얻고 싶지만 적절히 요청하는 법을 아직 배우지 못해서, 문제행동으로 표현하는 것입니다.",
    prevent: [
      "언제 가질 수 있는지 미리 알려 주시는 편이 좋습니다. 예를 들어 타이머나 '지금-다음' 카드로 \"조금 있다가 줄게\"를 눈에 보이게 하시면 됩니다.",
      "좋아하는 것을 끝내야 할 때는 미리 예고하시는 편이 좋습니다. \"5분 뒤에 정리할 거야, 이따 또 할 수 있어\"처럼 안내하는 것이 적절합니다.",
      "원하는 것을 적절히 요청할 기회를 하루 중에 자주 만들어 주시면 됩니다.",
      "\"안 돼\"만 반복하기보다 언제 어떻게 얻을 수 있는지 함께 알려 주시는 편이 좋습니다. 예를 들어 \"지금은 안 되지만, 밥 먹고 나서 하자\"처럼 말씀하시면 됩니다.",
    ],
    teach: [
      "원하는 것을 적절히 표현하는 방법을 가르치시면 됩니다. 예를 들어 그림 카드 건네기, \"주세요\"라고 말하기, 손으로 가리키기 같은 방법이 있습니다.",
      "\"기다리기\"도 조금씩 가르치는 것이 적절한데, 처음에는 아주 짧게 시작해서 기다리는 시간을 점차 늘려 가시면 됩니다.",
      "차례 지키기와 나눠 쓰기도 함께 알려 주시는 편이 좋으며, 특히 다른 아이와 함께 있을 때 필요합니다.",
    ],
    respond: [
      "문제행동을 할 때는 원하는 것을 주지 않는 것이 중요합니다. 그때 주시면 \"이렇게 하면 얻는구나\"를 배우게 됩니다.",
      "대신 바르게 요청하면 바로 주시면 됩니다. 처음에는 \"주세요\"라고 말하거나 카드를 건넬 때마다 즉시 반응해 주시고, 익숙해지면 \"조금 있다가 줄게\" 하고 잠깐 기다리게 하는 경우를 조금씩 섞어 잘 기다렸을 때 주시는 편이 좋습니다. 다른 아이가 가지고 노는 물건이면 \"빌려줘\"라고 요청하고 차례를 기다리게 하는 것이 적절하며, 사용 시간을 정해 둔 물건(예: 휴대폰·태블릿)은 정한 시간 안에서만 주시고 그 밖에는 언제 쓸 수 있는지 알려 주시면 됩니다.",
      PARENT_BURST.tangible,
    ],
  },
  physical: {
    why: "아이가 이런 행동을 하는 것은 몸이 아프거나 불편해서일 수 있습니다. \"아파요\"를 말이나 몸짓으로 전하지 못해서 행동으로 그 불편을 드러내는 것일 수 있으므로, 컨디션이 나쁜 날이나 특정 상황에서 행동이 늘어나는지 함께 살펴보시면 됩니다.",
    prevent: [
      "가장 먼저 병원 진료로 몸에 아픈 곳이 없는지 확인하시는 것이 중요합니다. 중이염, 치통, 배앓이, 변비, 위산 역류(속쓰림), 두통, 피부 가려움, 알레르기, 수면 문제 등 아이가 말로 표현하기 어려운 불편이 원인일 수 있기 때문입니다. 확인하는 동안 아래 방법도 함께 해 주시면 됩니다.",
      "행동이 심해지는 때(특정 시간, 식사 전후, 잠이 부족한 날 등)를 기록해 두시면 원인을 찾는 데 도움이 되며, 병원에 가실 때 이 기록을 함께 보여 주시면 됩니다.",
      "배고픔, 피로, 더위·추위 같은 기본적인 불편을 미리 해소하시는 편이 좋습니다. 규칙적인 식사와 충분한 수면·휴식이 특히 중요합니다.",
      "아플 것으로 예상되는 상황(병원 진료·처치, 특정 활동) 전에는 미리 알려 주시고 편안하게 해 주시는 편이 좋습니다.",
    ],
    teach: [
      "\"아파요\", \"도와주세요\"를 말이나 카드로 표현하도록 알려 주시면 됩니다. 아픈 곳을 손으로 가리키게 하거나, 아래 '얼마나 아파요?' 카드로 아픈 정도를 고르게 하시는 방법도 있습니다.",
      "아이가 불편을 알리면 바로 살펴보시고 도와주시면 되는데, 그래야 문제행동 대신 표현으로 도움을 받는 법을 배웁니다.",
      "조용하고 편안한 공간에서 쉬거나 심호흡으로 진정하는 방법을 알려 주시는 편이 좋으나, 아픈 것 자체는 병원에서 다루어야 합니다.",
    ],
    respond: [
      "아파서 하는 행동일 수 있으므로, 행동 자체보다 불편한 원인을 먼저 찾아보시는 편이 좋습니다.",
      "몸이 나아진 뒤에도 행동이 남으면 센터와 다시 상의하시면 됩니다.",
    ],
  },
};
// 학교(PBS) 학생 부모님용: '센터' 대신 담임 선생님·학교로 안내
function toSchoolParentText(t) {
  return String(t || "").replace(/센터와 정한 간격으로/g, "정해 둔 때마다").replace(/알려 주시면 계획에 함께 반영하겠습니다/g, "알려 주시면 학교 행동지원 계획에 반영됩니다").replace(/센터에/g, "담임 선생님이나 학교에").replace(/센터와/g, "담임 선생님이나 학교와");
}
function parentBipFor(func, setting, secondaryFuncs = [], flags = null) {
  let b = PARENT_BIP[func] || PARENT_BIP.sensory;
  const secs = (secondaryFuncs || []).filter((f) => f !== func);
  const fl = flags || {};
  // 2차 기능(신체 제외): 예방 첫 문장, '가르치기+바로 들어주기' 한 문장, 반응 첫 문장을 붙여 전문가용 2차 중재와 방향을 맞춘다
  // 빼앗기 문장: 선호물 기능만 있을 때도 (2026-12-09 검토)
  const grabPushP = (ok) => {
    const escOn = func === "escape" || secs.includes("escape");
    if (fl.grab && fl.food && ok)
      b = { ...b, respond: [...b.respond, "다른 사람 간식을 먹은 뒤 두드러기·입술 붓기·기침·숨쉬기 힘듦이 보이면 바로 119에 연락하시면 됩니다. 문제행동으로 가져간 간식 가운데 이미 입에 넣은 것은 억지로 빼지 마시고, 남은 것은 말없이 치우시며 빼앗긴 사람에게는 따로 챙겨 주시고, 그 뒤에 바르게 요청하면 간식 시간이고 하던 일이 없을 때는 바로 주시되, 그렇지 않으면 언제 먹을 수 있는지 알려 주시면 됩니다."
        + (escOn ? " 하던 일이 있었다면 그 일은 그대로 이어 가게 하시면 됩니다." : "")] };
    if (fl.grab && (!fl.food || fl.objToo) && ok)
      b = { ...b, respond: [...b.respond, "문제행동으로 가져간 물건은 눈을 맞추거나 꾸짖지 않고 원래 가진 사람에게 담담하게 돌려주게 하시면 됩니다. " + (fl.harmful
        ? "돌려주지 않으려 하면 억지로 빼앗지 마시고, 어떻게 돌려받을지는 다음 상담 때 센터와 함께 정하시면 됩니다."
        // 2026-12-06 원장 승인: 전문가용 절차를 쉬운 말로
        : "돌려주지 않으려 하면 억지로 빼앗기보다 말없이 곁에서 기다리시고, 그동안 다른 간식이나 영상은 주지 않으시면 됩니다."
          + (escOn ? " 하던 일이 있었다면 그 일은 그대로 남겨 두셨다가 물건을 내려놓으면 바로 이어 가게 하시면 됩니다." : ""))] };
  };
  secs.filter((f) => f !== "physical" && PARENT_BIP[f]).forEach((f) => {
    const combo = (func === "attention" && f === "escape") || (func === "escape" && f === "attention"); // 아래에서 맞춤 문장을 넣음
    const escOn = func === "escape" || secs.includes("escape"); // 회피가 있으면 요청이 과제에서 빠져나가는 길이 되지 않게 (2026-12-01)
    const teachSec = PARENT_SEC.teach[f] + (f === "tangible" && escOn ? " 다만 해야 할 일을 하던 중에 요청하면 정한 만큼 마친 뒤에 들어주시면 됩니다."
      : f === "sensory" && escOn ? " 다만 해야 할 일을 하던 중이라면 손에 쥐고 쓸 수 있는 도구를 건네시거나, 정한 만큼 마친 뒤에 쓰게 하시면 됩니다." : "");
    b = { ...b, prevent: [...b.prevent, PARENT_SEC.prevent[f] || PARENT_BIP[f].prevent[0]], teach: [...b.teach, teachSec], respond: combo ? b.respond : [...b.respond, PARENT_BIP[f].respond[0]] };
    grabPushP((func === "tangible" && f === "attention") || (func === "attention" && f === "tangible"));
  });
  grabPushP(func === "tangible" && !secs.includes("attention"));
  // 2차가 회피일 때: 요청이 과제에서 빠져나가는 통로가 되지 않게 (전문가용 A3과 같은 뜻, 원장 승인 2026-12-01)
  if (secs.includes("escape") && func === "tangible")
    b = { ...b, respond: b.respond.map((t) => t === PARENT_BIP.tangible.respond[1] ? t + " 다만 해야 할 일을 하던 중에 요청하면 \"이것 먼저 하고, 그다음에 줄게\"라고 알려 주시고 정한 만큼 마친 뒤에 주시면 됩니다." : t) };
  if (secs.includes("escape") && func === "sensory")
    b = { ...b, teach: b.teach.map((t) => t === PARENT_BIP.sensory.teach[1] ? t + " 다만 해야 할 일을 하던 중이라면 손에 쥐고 쓸 수 있는 도구를 건네시거나, 정한 만큼 마친 뒤에 쓰게 하시면 됩니다." : t) };
  // 통증이 의심될 때 문장: 반응 칸 위쪽(안전 문장 바로 다음)에 둔다 (원장 승인 2026-12-01)
  let painLine = null;
  // 2차가 신체·통증이면 병원 진료 권유를 예방 맨 앞에, '아파요' 가르치기를 덧붙인다
  if (func !== "physical" && (secondaryFuncs || []).includes("physical")) {
    b = { ...b, prevent: [PARENT_SEC.prevent.physical, ...b.prevent], teach: [...b.teach, PARENT_SEC.teach.physical] };
    painLine = "아파 보이는 날에는 아래의 반응 방법보다 먼저 쉬게 하시고, 아픈 곳이 없는지 살펴보시면 됩니다.";
  }
  // 관심+회피가 겹칠 때: 전문가용 4번에 덧붙는 문장과 같은 뜻을 부모님용에도 넣는다
  if (func === "attention" && (secondaryFuncs || []).includes("escape")) {
    b = { ...b, respond: [...b.respond, "해야 할 일을 하던 중에 이런 행동이 나오면 반응은 줄이되 하던 일은 말이나 시범으로 도와 짧게라도 마무리하도록 이끄시는 편이 좋습니다. 그래야 이 행동을 하면 할 일이 없어진다고 배우지 않습니다."] };
  }
  if (func === "escape" && (secondaryFuncs || []).includes("attention")) {
    b = { ...b, respond: [...b.respond, "하던 일을 이어 가게 할 때는 돕는 말과 시범만 짧게 하시고 칭찬·잔소리·눈맞춤은 줄이셔서, 그 시간이 관심을 받는 시간이 되지 않게 하시면 됩니다."] };
  }
  // 자해·공격: 과제 마무리·선호물 미제공은 센터와 정한 방법을 따르게 단서를 붙인다 (A8 원장 승인 2026-12-01) (원장 승인 2026-12-01)
  // 2026-12-01 밤 원장 승인: 기능별 '다만 다치게 하는 행동…' 꼬리는 맨 위 안전 문장 하나로 합침 (아래 top 참고)
  // 2026-12-02: 엄마 입장 검토 — 자해·공격 아이에게 '끝까지 마무리·버티기'가 조건 없이 읽히지 않게 범위를 붙임
  // 2026-12-06 원장 승인: 무시하기·과제 이어 가기는 다치게 하지 않는 그 밖의 가벼운 행동에만
  if (fl.harmful) {
    b = { ...b, respond: b.respond.map((t) => t === PARENT_ESC_R0 || t.startsWith("해야 할 일을 하던 중에 이런 행동이 나오면")
      ? (t.startsWith("문제행동이 나왔다고 과제를 거두시면")
        ? "이 행동이 아닌, " + (fl.teen || fl.older ? "짜증 내기" : "칭얼대기") + "처럼 가벼운 다른 행동이 나왔을 때 " + t.replace("문제행동이 나왔다고 과제를 거두시면", "과제를 거두시면")
        : t.replace("해야 할 일을 하던 중에 이런 행동이 나오면", "해야 할 일을 하던 중에 이 행동이 아닌, " + (fl.teen || fl.older ? "짜증 내기" : "칭얼대기") + "처럼 가벼운 다른 행동이 나오면").replace("그래야 이 행동을 하면 할 일이 없어진다고", "그래야 " + (fl.teen || fl.older ? "짜증을 내면" : "칭얼대면") + " 할 일이 없어진다고"))
      : t.startsWith("위험하지 않은 문제행동에는") ? t.replace("위험하지 않은 문제행동에는", "이 행동이 아닌, " + (fl.teen || fl.older ? "짜증 내기" : "칭얼대기") + "처럼 가벼운 다른 행동에는")
      : /잠시 더 심해질 수 있으나/.test(t) ? t.replace("그동안 통하던 방법이 더 이상 통하지 않으면 처음에는 문제행동이", "반응을 줄인 가벼운 다른 행동은 처음에는").replace("할 일을 거두지 않고 이어 가게 하면 처음에는 문제행동이", "가벼운 행동에도 할 일을 거두지 않고 이어 가게 하면 처음에는 그 행동이").replace("이 행동에 원하는 것을 주지 않으면 처음에는 문제행동이", "가벼운 행동에도 원하는 것을 주지 않으면 처음에는 그 행동이") + " 다만 다칠 만큼 심해지면 아래 안전 방법을 먼저 따르시면 됩니다."
      : t) };
  }
  // 감각 + 뛰쳐나가기: '소리나 느낌' 예시는 맞지 않으므로 뺀다 (2026-12-06)
  // 자해·공격도 '소리나 느낌' 예시를 빼고 바로 센터와 상의로 (2026-12-06)
  if (fl.elope || fl.harmful || fl.noSoundEx) b = { ...b, respond: b.respond.map((t) => t.replace(" 예를 들어 그 행동으로 나는 소리나 느낌이 덜 생기도록 주변을 바꾸실 수 있습니다.", "")) };
  // 드러눕는 아이(다치게 하지 않을 때): 부모님께 구체적인 방법 (원장 결정 2026-12-09)
  if (fl.dropDown && !fl.harmful) b = { ...b, respond: b.respond.map((t) => t === PARENT_ESC_R0 ? t + " 바닥에 누워 울어도 곁에서 차분히 기다리셨다가, 울음이 잦아들면 \"하나만 같이 하자\" 하며 할 일을 짚어 보여 주시는 편이 좋습니다." : t) };
  // 청소년 선호물: '차례 지키기와 나눠 쓰기' 줄은 뺀다 (원장 결정 2026-12-09)
  if (fl.teen) b = { ...b, teach: b.teach.filter((t) => !t.startsWith("차례 지키기와 나눠 쓰기")) };
  // 자해·공격 아이: '~라면' 가정 대신 그대로 말한다 (2026-12-08)
  if (fl.harmful) b = { ...b, respond: b.respond.map((t) => t.startsWith("문제행동에는 차분하게 반응하시는 편이 좋으며, 가능하면 그 행동이 주는 자극을")
    ? "문제행동에는 차분하게 반응하시는 편이 좋습니다. 이 행동은 몸을 다치게 할 수 있으므로, 그 행동이 주는 자극을 줄이는 방법은 센터와 먼저 상의하신 뒤 쓰시는 편이 좋습니다." : t) };
  // 소리 나는 행동도, 자해·공격도 아니면 '자극 줄이기'가 무엇인지 알기 어려우므로 차분하게 반응하기만 남긴다 (원장 승인 2026-12-08)
  if ((fl.noSoundEx || fl.elope) && !fl.harmful) b = { ...b, respond: b.respond.map((t) => t.startsWith("문제행동에는 차분하게 반응하시는 편이 좋으며, 가능하면 그 행동이 주는 자극을")
    ? "문제행동에는 차분하게 반응하시는 편이 좋습니다." : t) };
  if (fl.harmful) b = { ...b, respond: b.respond.map((t) => t.startsWith("하던 일을 이어 가게 하는 과정이 관심을 받는 시간이 되지 않도록")
    ? t.replace("하던 일을 이어 가게 하는 과정이", "가벼운 다른 행동 뒤에 하던 일을 이어 가게 할 때는, 그 과정이") : t) };
  // 뛰쳐나가기: 반응 칸에도 '먼저 따라가 데려오기'
  if (fl.elope && !fl.classElope) {
    b = { ...b, respond: [...b.respond, fl.teen
      ? (func === "physical"
        ? "말없이 나갔다면 먼저 안전한 곳에 있는지 확인하시고(혼자 다니기 어려운 아이라면 바로 따라가 데려오시고, 위험한 곳으로 가는데 불러도 멈추지 않으면 앞질러 막아 세우시고), 돌아온 뒤에는 아픈 곳이 없는지 먼저 살펴보시면 됩니다."
        : fl.attn
        ? "말없이 나갔다면 먼저 안전한 곳에 있는지 확인하시고(혼자 다니기 어려운 아이라면 말과 눈맞춤을 줄인 채 바로 따라가 데려오시되, 찻길처럼 위험한 곳으로 가면 짧게 불러 멈추게 하시고, 그래도 멈추지 않으면 앞질러 막아 세우시고), 돌아온 뒤에는 길게 이야기하기보다 짧고 담담하게 하던 일로 이끄시면 됩니다."
        : "말없이 나갔다면 먼저 안전한 곳에 있는지 확인하시고(혼자 다니기 어려운 아이라면 바로 따라가 데려오시고, 위험한 곳으로 가는데 불러도 멈추지 않으면 앞질러 막아 세우시고), 돌아온 뒤에는 길게 이야기하기보다 짧고 담담하게 하던 일로 이끄시면 됩니다.")
      : func === "physical"
      ? "밖으로 뛰어나가면 바로 따라가 안전하게 데려오시는 것이 우선이며(찻길처럼 위험한 곳으로 가는데 불러도 멈추지 않으면 앞질러 막거나 손을 잡아 세우시고), 데려온 뒤에는 다친 곳이나 아파하는 곳이 없는지 먼저 살펴보시면 됩니다."
      : fl.attn
      ? "밖으로 뛰어나가면 바로 따라가 안전하게 데려오시는 것이 우선인데, 이때 말과 눈맞춤은 줄이시되 찻길처럼 위험한 곳으로 가면 짧게 불러 멈추게 하시고, 그래도 멈추지 않으면 앞질러 막거나 손을 잡아 세우시며, 데려온 뒤에도 길게 이야기하기보다 짧고 담담하게 하던 일로 이끄시면 됩니다."
      : "밖으로 뛰어나가면 바로 따라가 안전하게 데려오시는 것이 우선이며(찻길처럼 위험한 곳으로 가는데 불러도 멈추지 않으면 앞질러 막거나 손을 잡아 세우시고), 데려온 뒤에는 길게 이야기하기보다 짧고 담담하게 하던 일로 이끄시면 됩니다."] };
  }
  // 통증 점수도 비슷하게 높으면(2차로 고르지 않았어도): 몸 상태 먼저
  if (fl.painCheck) painLine = "아파 보이는 날에는 아래의 반응 방법보다 먼저 쉬게 하시고, 아픈 곳이 없는지 살펴보시면 됩니다. 이런 날이 잦으면 병원 진료를 받아 보시는 편이 좋습니다.";
  // 맨 위: 다치게 하는 행동의 안전 문장 → 그다음 통증 문장
  const top = [];
  if (fl.harmful) top.push(func === "physical"
    ? "다치게 하는 행동이 나오면 먼저 아이와 주변 사람의 안전을 지키시고, 진정된 뒤에 다친 곳과 아픈 곳이 있는지 살펴보시면 됩니다."
    // 기능별 단서를 맨 위 안전 문장 하나에 합친다 (원장 승인 2026-12-01)
    : (() => {
        const escOn = func === "escape" || secs.includes("escape");
        const parts = []; // 물건 돌려받기는 아래 항목에서 따로 말하므로 되풀이하지 않음 (2026-12-09)
        return "다치게 하는 행동이 나오면 다른 방법보다 먼저 아이와 주변 사람의 안전을 지켜 주시고, "
          + (parts.length ? parts.join("와 ") + "를 포함한 대응은 " : "어떻게 대응할지는 ") + "다음 상담 때 센터와 함께 정하시면 되며, 그전까지는 진정된 뒤 꾸짖거나 길게 말하지 않고 아이가 하던 일로 담담하게 돌아가게 하시면 됩니다."
          ; // 원장 결정 2026-12-09: 정할 때까지 할 일 한 줄 // 나3: '정하기 전까지는 …' 문장은 뺀다 — 안전 먼저, 대응은 상담 때 정함 (원장 결정 2026-12-09)
      })());
  // 선호물 기능이 있으면 아픈 날에도 행동 직후에는 주지 않게 (원장 승인 2026-12-01)
  // 2026-12-02 엄마 검토 2명: 회피 기능이면 '아파 보이면 쉬게'가 행동 직후 쉬기로 읽히지 않게
  if (painLine && (func === "escape" || secs.includes("escape"))) painLine = painLine.replace("아파 보이는 날에는 아래의 반응 방법보다 먼저 쉬게 하시고, 아픈 곳이 없는지 살펴보시면 됩니다.", "아파 보이는 날에는 해야 할 일을 시작하기 전에 미리 쉬게 하거나 양을 줄이시고, 하던 중이라도 아파 보이면 아래의 반응 방법보다 먼저 멈추고 아픈 곳이 없는지 살펴보시면 됩니다.");
  if (painLine && (func === "tangible" || secs.includes("tangible"))) painLine += " 다만 원하는 것은 행동 직후에 주지 마시고, 진정된 뒤 바르게 요청하면 그때 주시면 됩니다.";
  if (painLine) top.push(painLine);
  // 옷 벗기·자리 이탈 (원장 승인 2026-12-07)
  if (fl.undress) b = { ...b, respond: [...b.respond, "옷을 벗으면 꾸짖거나 길게 말하지 않고 표정도 줄인 채 담담하게 다시 입게 하시고, 혼자 입기 어려우면 도와 입혀 주신 뒤 " + (painLine ? "아파 보이지 않으면 " : "") + "하던 일로 돌아가게 하시면 됩니다."] };
  if (fl.seat) b = { ...b, respond: [...b.respond, ((setting === "school" || setting === "pbs") ? "숙제처럼 앉아서 해야 하는 시간에 " : "") + "자리를 뜨면 길게 말하지 않고 짧게 자리로 안내하시고, " + (painLine ? "아파 보이지 않으면 " : "") + "하던 일을 이어 가게 하시면 됩니다."] };
  // 통증이 의심되면 뛰쳐나갔다 데려온 뒤에도 몸 상태부터 (전문가용과 맞춤, 2026-12-06)
  if (painLine && fl.elope) b = { ...b, respond: b.respond.map((t) => t.replace("데려온 뒤에는 길게", "데려온 뒤에는 먼저 아픈 곳이 없는지 살피시고, 길게").replace("데려온 뒤에도 길게", "데려온 뒤에는 먼저 아픈 곳이 없는지 살피시고, 길게").replace("돌아온 뒤에는 길게", "돌아온 뒤에는 먼저 아픈 곳이 없는지 살피시고, 길게")) };
  if (top.length) b = { ...b, respond: [...top, ...b.respond] };
  // 아이에게 맞는 예시로 (2026-12-09): 학령기는 숙제·정리, 뛰쳐나가는 아이는 '자리에 있었구나'
  if (fl.older && !fl.teen) b = { ...b, prevent: b.prevent.map((t) => t.replace("\"양치 먼저 할까, 옷 먼저 입을까?\"", "\"숙제 먼저 할까, 정리 먼저 할까?\"")) };
  // 감각 예시를 아이 행동에 맞춘다 (2026-12-09)
  if (fl.oral === false) b = { ...b, why: b.why.replace("(만지는 느낌, 움직이는 느낌, 보는 느낌 등)", "(듣는 느낌, 만지는 느낌, 움직이는 느낌, 보는 느낌 등)"), prevent: b.prevent.map((t) => t.replace("무엇을 보거나 듣거나 만지거나 입에 넣을 때, 또는", "무엇을 보거나 듣거나 만질 때, 또는")) };
  if (fl.oral === true) b = { ...b, why: b.why.replace("(만지는 느낌, 움직이는 느낌, 보는 느낌 등)", "(입으로 깨물 때의 느낌 등)"), prevent: b.prevent.map((t) => t.replace("무엇을 보거나 듣거나 만지거나 입에 넣을 때, 또는 몸을 움직일 때 행동이 나오는지", "어떤 때 입에 넣거나 깨무는 행동이 나오는지")) };
  // 다치게 하는 행동이 없으면 그 단서는 빼고, 학교 감각은 전문가용처럼 감각 줄이기 예시를 뺀다
  if (!fl.harmful) b = { ...b, respond: b.respond.map((t) => t.replace(" 다만 자기 몸이나 다른 사람을 다치게 하는 행동이라면 이 방법을 쓰기 전에 센터와 먼저 상의하시면 됩니다.", "")) };
  if ((setting === "school" || setting === "pbs") && func === "sensory") b = { ...b, respond: b.respond.map((t) => t.replace(/ 가능하면 그 행동이 주는 자극을 안전한 범위에서 줄여 주시면 됩니다\. 예를 들어 그 행동으로 나는 소리나 느낌이 덜 생기도록 주변을 바꾸실 수 있습니다\./, "").replace("문제행동에는 차분하게 반응하시는 편이 좋으며,", "문제행동에는 차분하게 반응하시는 편이 좋습니다.")) };
  if (fl.teen) b = { ...b, prevent: b.prevent.map((t) => teenize(t, fl)), teach: b.teach.map((t) => teenize(t, fl)), respond: b.respond.map((t) => teenize(t, fl)) };
  // 초등 이하는 휴대폰 예시 대신 태블릿·영상 (중·고등학생 말로 바꾼 뒤에 적용, 2026-12-09)
  if (isFoodOnly(fl)) { const ff = (t) => t.replace("원하는 물건을 언제 가질 수 있는지", "간식을 언제 먹을 수 있는지").replace(/사용 시간을 정해 둔 물건(\(예: [^)]*\))?은 정한 시간 안에서만 주시고 그 밖에는 언제 쓸 수 있는지/, "간식은 정해 둔 시간 안에서만 주시고 그 밖에는 언제 먹을 수 있는지"); b = { ...b, prevent: b.prevent.map(ff), teach: b.teach.map(ff), respond: b.respond.map(ff) }; } // 간식만 빼앗는 아이 (2026-12-09)
  if (!fl.teen) b = { ...b, prevent: b.prevent.map((t) => t.replace("(예: 휴대폰·태블릿)", "(예: 태블릿·영상)")), teach: b.teach.map((t) => t.replace("(예: 휴대폰·태블릿)", "(예: 태블릿·영상)")), respond: b.respond.map((t) => t.replace("(예: 휴대폰·태블릿)", "(예: 태블릿·영상)")) };
  // 뛰쳐나가기·자리 이탈 아이 칭찬 예시 (중·고등학생 말로 바꾼 뒤에 적용, 2026-12-09)
  if ((fl.elope || fl.seat) && !fl.teen) b = { ...b, teach: b.teach.map((t) => t.replace("\"장난감을 제자리에 두었구나\"", "\"끝까지 자리에 있었구나\"")), prevent: b.prevent.map((t) => t.replace("\"장난감을 제자리에 두었구나\"", "\"끝까지 자리에 있었구나\"")) };
  if ((fl.older || setting === "school" || setting === "pbs") && !fl.teen) { const ex = (t) => t.replace("\"이거 다 하면 안아 줄게\"", "\"이거 다 하면 같이 이야기하자\"").replace("\"혼자서 신발을 신었구나\"", "\"숙제를 다 했구나\"").replace("\"장난감을 제자리에 두었구나\"", "\"가방을 제자리에 두었구나\""); b = { ...b, prevent: b.prevent.map(ex), teach: b.teach.map(ex) }; } // 초등 이상 예시 (2026-12-09 검토)
  const soft = (t) => commFit(String(t).replace(/위험하지 않은 문제행동/g, "위험하지 않은 가벼운 행동").replace(/문제행동/g, "이 행동"), fl);
  b = { why: soft(b.why), prevent: b.prevent.map(soft), teach: b.teach.map(soft), respond: b.respond.map(soft) };
  if (fl.teen) b = { why: teenChild(b.why), prevent: b.prevent.map(teenChild), teach: b.teach.map(teenChild), respond: b.respond.map(teenChild) };
  if (setting !== "school" && setting !== "pbs") return b;
  return { why: toSchoolParentText(b.why), prevent: b.prevent.map(toSchoolParentText), teach: b.teach.map(toSchoolParentText), respond: b.respond.map(toSchoolParentText) };
}
// 문서에 보이는 기능 표시: 고른 기능 = 1차, 실제로 중재를 붙인 기능 = 2차, 나머지 = 별도 (점수표가 아니라 이 문서 기준)
function docTiers(agg, bip) {
  if (!agg || !agg.tiers) return [];
  const secs = bip.secondaryFuncs || [];
  const out = agg.tiers.filter((t) => t.tier !== "minor" || t.func === bip.func)
    .map((t) => ({ func: t.func, tier: t.func === bip.func ? "primary" : secs.includes(t.func) ? "secondary" : "tertiary" }));
  if (!out.some((t) => t.func === bip.func)) out.unshift({ func: bip.func, tier: "primary" });
  // 점수가 낮아도 직접 2차로 고른 기능은 2차로 보인다
  secs.forEach((f) => { if (!out.some((t) => t.func === f)) out.push({ func: f, tier: "secondary" }); });
  const rank = { primary: 0, secondary: 1, tertiary: 2 };
  return out.sort((a, b) => rank[a.tier] - rank[b.tier]);
}
function docTierNote(tiers, bip) {
  const parts = [];
  if (bip.secManual && (bip.secondaryFuncs || []).length) parts.push("※ 2차 기능은 평가 점수가 아니라 관찰을 바탕으로 직접 선택했다.");
  if (tiers.some((t) => t.tier === "tertiary")) parts.push((bip.flags && bip.flags.painCheck && (bip.consequence || []).some((t) => String(t).includes("통증·신체 불편 점수도"))
    ? "※ 통증·신체 불편은 따로 중재 항목을 세우지 않았으나, 점수가 높게 나와 4번에 몸 상태를 먼저 확인하는 항목을 두었다."
    : "※ 별도 기능은 이 중재안에 포함하지 않는다.") + (bip.func === "physical" ? " (원인 확인 뒤 다시 평가한다)" : ""));
  return parts.join(" ");
}
// 주 기능 줄: 직접 고른 경우 "(사회적 부적강화, 직접 선택)"처럼 괄호를 하나로
function mainFuncLabel(bip, agg) {
  const direct = agg && agg.primary && (agg.ambiguous || agg.primary !== bip.func);
  return direct ? bip.funcName.replace(/\)$/, ", 직접 선택)") : bip.funcName;
}
// 2026-12-01 원장 결정: BIP 글쓰기 AI(전문가용·부모님용)는 지우지 않고 꺼 둔다. 설문·ABC 사진 읽기 AI는 그대로 쓴다.
// 다시 켜려면 false를 true로 바꾸면 된다.
const BIP_WRITE_AI_ON = false;
// 등록 화면 '아이 정보' 칸 중 채운 것만 전문가용 대상 정보 표에 넣는다 (화면·PDF·복사). 부모님용에는 넣지 않는다
// (부모님이 준 정보이고, '악화·진정' 같은 말은 부모님께 어렵기 때문)
function childInfoRows(c) {
  return [["강화제", c && c.likes], ["의사소통", c && c.comm], ["행동 모습", c && c.behaviorDetail], ["악화·진정", c && c.triggers]]
    .map(([k, v]) => [k, String(v || "").trim()]).filter(([, v]) => v);
}
// 표적행동 표시: 앞뒤 따옴표를 지우고, 비어 있으면 문서에는 빈칸으로
function targetLabel(t, emptyText = "________") {
  const v = String(t || "").trim().replace(/^['"‘’“”]+|['"‘’“”]+$/g, "").trim();
  return v || emptyText;
}
// 부모님용 맨 위 요약 상자: 보이는 행동 + 집에서 이것만은 꼭 3줄 (원장 승인 2026-12-09, 표 안이므로 개조식)
// 말을 주로 쓰지 않는 중·고등학생: '말로 요청'을 그 학생이 쓰는 방법으로 (원장 승인 2026-12-09)
function teenChild(t) { return String(t).replace(/아이(?![디스콘템])/g, "자녀"); }
function commFit(t, flags) {
  const f = flags || {};
  if (f.commMode === "말") return String(t).replace("그림 교환(PECS), ", "").replace("예: 그림 교환(PECS)·", "예: ")
    .replace("'쉬고 싶어요' 카드로 잠깐 쉬기를 요청", "'쉬고 싶어요'라고 말해 잠깐 쉬기를 요청").replace("'쉬고 싶어요'를 말이나 카드로 알리면", "'쉬고 싶어요'를 말로 알리면").replace("\"아파요\"를 말이나 몸짓으로 전하지 못해서", "\"아파요\"를 말로 전하지 못해서");
  if (f.commMode === "그림·카드" || f.commMode === "몸짓") t = String(t) // 말이 아닌 아이에게 '말하기' 예시 빼기 (2026-12-09 샘플 검토)
    .replace(", '봐 주세요' 말하기,", ",").replace(", '쉬어요' 말하기.", ".").replace(", '주세요' 말하기,", ",")
    .replace("'아파요'·'도와주세요' 말하기·카드", "'아파요'·'도와주세요' 카드").replace("'아파요' 말하기·카드", "'아파요' 카드")
    .replace("\"봐 주세요\"라고 말하기, '봐 주세요' 카드 건네기", f.commMode === "몸짓" ? "손 들기처럼 정해 둔 몸짓으로 부르기" : "'봐 주세요' 카드 건네기")
    .replace("\"봐 주세요\"라고 말하거나 '봐 주세요' 카드를 건네는 것처럼", f.commMode === "몸짓" ? "손 들기처럼 정해 둔 몸짓으로 부르는 것처럼" : "'봐 주세요' 카드를 건네는 것처럼")
    .replace("그림 카드를 건네거나 \"주세요\"라고 말하는 것처럼", f.commMode === "몸짓" ? "손을 내밀거나 정해 둔 몸짓으로 요청하는 것처럼" : "그림 카드를 건네는 것처럼")
    .replace("'봐 주세요'가 익숙해진 뒤에", f.commMode === "몸짓" ? "정해 둔 몸짓으로 부르기가 익숙해진 뒤에" : "'봐 주세요' 카드가 익숙해진 뒤에")
    .replace("\"봐 주세요\"처럼 바르게 부르면", f.commMode === "몸짓" ? "정해 둔 몸짓으로 바르게 부르면" : "'봐 주세요' 카드로 바르게 부르면");
  if (!f.teen || (f.commMode !== "그림·카드" && f.commMode !== "몸짓")) return t;
  const w = f.commMode === "몸짓" ? "말이나 정해 둔 몸짓으로" : "말이나 카드로";
  return String(t).replace(/말로 (요청|알리|묻|표현)/g, w + " $1").replace("말이나 미리 정한 신호, 몸짓처럼", f.commMode === "몸짓" ? "말이나 정해 둔 몸짓처럼" : "말이나 카드, 미리 정한 신호처럼").replace("말이나 정해 둔 신호로 알리면", f.commMode === "몸짓" ? "말이나 정해 둔 몸짓으로 알리면" : "말이나 카드로 알리면");
}
function parentTopBox(func, flags, target) {
  const fl = flags || {};
  const L = {
    escape: ["할 일은 잘게 나누고, 얼마나 하면 끝나는지 먼저 보여 주기", "\"쉬고 싶어요\"·\"도와주세요\"를 알리면 바로 들어주기",
      fl.dropDown ? "드러누워도 할 일은 치우지 않고, 잦아들면 \"하나만 같이 하자\"로 이어 가기" : "이 행동이 나와도 할 일을 바로 거두지 않고, 정한 만큼은 함께 마무리하기"],
    attention: ["바르게 있을 때 먼저 다가가 자주 관심 주기", "\"봐 주세요\"처럼 바르게 부르면 바로 눈을 맞춰 반응하기", "위험하지 않은 행동에는 말·눈맞춤을 줄이고 담담하게 대하기"],
    tangible: ["좋아하는 것을 끝내야 할 때는 미리 예고하기", "말이나 카드로 바르게 요청하면 바로 들어주기(사용 시간을 정한 물건은 정한 시간 안에서)", "이 행동으로는 원하는 것을 주지 않기"],
    sensory: ["행동이 언제 나오는지 살펴보고, 비슷한 느낌을 주는 도구를 손 닿는 곳에 두기", "정해진 때마다 좋아하는 감각 놀이를 미리 하게 하기", "도구를 바르게 쓰면 바로 칭찬하기"],
    physical: ["아파 보이면 하던 일을 멈추고 아픈 곳이 없는지 살피기", "\"아파요\"를 말이나 카드로 알리게 가르치기", "행동이 갑자기 심해지면서 열·구토가 있으면 바로 진료받기"],
  };
  const lines = [...(L[func] || L.escape)];
  // 다치게 하는 행동이 있으면 셋째 줄은 안전 (대응 방법은 상담 때 정함, 나3과 같게)
  if (fl.harmful) lines[2] = "다치게 하는 행동이 나오면 다른 것보다 먼저 안전 지키기";
  else if (fl.elope && !fl.classElope) lines[2] = "밖으로 뛰어나가면 바로 따라가 안전하게 데려오기"; // 뛰쳐나가기는 반응 줄이기보다 안전이 먼저
  else if (func === "escape" && fl.painFirst) lines[2] = "아파 보이면 먼저 멈추고 살핀 뒤, 아니면 정한 만큼은 함께 마무리하기"; // 통증 예외 (2026-12-09 검토)
  if (fl.teen) for (let i = 0; i < lines.length; i++) lines[i] = lines[i].replace("\"봐 주세요\"처럼 바르게 부르면 바로 눈을 맞춰 반응하기", "\"잠깐 이야기할 수 있어요?\"처럼 바르게 말을 걸면 바로 반응하기").replace("말이나 카드로", fl.commMode === "그림·카드" ? "말이나 카드로" : fl.commMode === "몸짓" ? "말이나 정해 둔 몸짓으로" : "말로").replace("좋아하는 감각 놀이를", "좋아하는 감각 활동을");
  if (isFoodOnly(fl)) for (let i = 0; i < lines.length; i++) lines[i] = lines[i].replace("(사용 시간을 정한 물건은 정한 시간 안에서)", "(간식은 정한 시간 안에서)");
  return { beh: targetLabel(target, ""), lines: lines.map((t) => commFit(t, fl)).map((t) => fl.teen ? teenChild(t) : t) };
}

function parentSafetyFor(setting, flags) {
  // 표적행동이 자해·공격이 아니면 자해·때리기 문장은 빼고 '새로 나오면 알리기'만 (원장 승인 2026-12-07)
  if (flags && !flags.harmful) {
    const first = "행동이 갑자기 심해지거나, 자기 몸이나 다른 사람을 다치게 하는 행동이 새로 나오면 센터에 알려 주시면 계획에 함께 반영하겠습니다."; // 위험하지 않은 행동에는 119로 시작하지 않음 (2026-12-09 검토)
    const pain = flags.painFirst || flags.noExt ? " 행동이 갑자기 심해지면서 열이나 구토가 있거나, 특정 부위를 못 만지게 하거나, 걷지 않으려 하면 그날 바로 병원(밤·주말에는 응급실)에 가시는 편이 좋고, 열이 나면서 처져 깨우기 어렵거나 경련이 있으면 바로 119에 연락하시면 됩니다." : "";
    const list = [first + pain, ...(flags.elope && !flags.classElope ? [flags.teen ? ELOPE_SAFETY.parentTeen : ELOPE_SAFETY.parent] : [])];
    const listT = flags.teen ? list.map(teenChild) : list;
    return (setting === "school" || setting === "pbs") ? listT.map(toSchoolParentText) : listT;
  }
  // 뛰쳐나갈 수 있는 아이는 '거리 두기'가 놓치기로 읽히지 않게 (원장 승인 2026-12-01)
  const base = flags && flags.elope ? CRISIS_SAFETY.parent.map((t) => t.startsWith("남을 때리거나 밀치거나 물건을 던지거나 엎는") ? t + " 다만 밖으로 뛰어나갈 수 있는 아이라면 거리를 두더라도 눈을 떼지 않으시는 편이 좋습니다." : t) : CRISIS_SAFETY.parent;
  // 2026-12-02 엄마 검토: 부모보다 체격이 큰 청소년은 다가가지 않고 112
  const base2 = flags && flags.teen ? base.map((t) => t.startsWith("남을 때리거나 밀치거나 물건을 던지거나 엎는") ? t + " 아이 체격이 부모님보다 커서 다가가기 어렵다면 위험한 물건을 치우고 거리를 둔 채 지켜보시며, 가족이 위험하면 바로 112에 신고하시면 됩니다." : t) : base;
  // 2026-12-02 소아과 관점 검토: 통증 신호가 있는 아이는 급한 질환 신호를 놓치지 않게
  const base3 = flags && (flags.painFirst || flags.noExt) ? base2.map((t, i) => i === 0 ? t + " 행동이 갑자기 심해지면서 열이나 구토가 있거나, 특정 부위를 못 만지게 하거나, 걷지 않으려 하면 그날 바로 병원(밤·주말에는 응급실)에 가시는 편이 좋고, 열이 나면서 처져 깨우기 어렵거나 경련이 있으면 바로 119에 연락하시면 됩니다." : t) : base2; // 머리 119는 자해 문장에만 둔다 (2026-12-08)
  // 자기 몸에만 하면 자해 문장만, 남·물건에만 하면 때리기 문장만 (원장 승인 2026-12-08)
  const kindP = (k) => k === "bite" && !flags.sens ? SIB_KIND_SAFETY.bite.parent.replace("평소 손 닿는 곳에 두시고, 손을 깨물려 하면 손 가까이 내밀어 대신 씹게 하시면 됩니다.", "평소 손 닿는 곳에 두어 스스로 쓰게 하시되, 깨물기 시작한 순간에 건네지는 않는 편이 좋습니다.") : SIB_KIND_SAFETY[k].parent;
  const base3k = flags && flags.sibKind && SIB_KIND_SAFETY[flags.sibKind] ? base3.map((t) => t.startsWith("자해 행동이 나오는 동안에는") ? kindP(flags.sibKind)
    : t.replace("머리를 부딪치는 자해라면 그 바닥이나 벽 쪽에 쿠션을 대어 주시면 됩니다.", "자해에는 앞에 적은 방법을 쓰시면 됩니다.")) : base3;
  const one = flags && flags.harmful && flags.sib !== undefined && flags.aggr !== undefined && !(flags.sib && flags.aggr);
  const base4 = !one ? base3k : base3k
    .filter((t) => flags.sib ? !t.startsWith("남을 때리거나 밀치거나 물건을 던지거나 엎는") : !t.startsWith("자해 행동이 나오는 동안에는") && !(flags.sibKind && SIB_KIND_SAFETY[flags.sibKind] && t === kindP(flags.sibKind)))
    .map((t) => flags.sib ? t : ((u) => { const B = " 혼자 대응하기 어려우면 집에 있는 다른 어른을 먼저 부르시고, 형제자매가 있으면 다른 방으로 데려가시면 됩니다." + (flags.teen ? "" : " 다른 어른이 없으면 거리를 둔 채 지켜보시면 됩니다."); return u.includes(" 아이 체격이") ? u.replace(" 아이 체격이", B + " 아이 체격이") : u.startsWith("남을 때리거나 밀치거나 물건을 던지거나 엎는") ? u + B : u; })(t.replace(/ 자해와 때리기가 함께 나오면[^.]*\.( 다가가야 할 때는[^.]*\.)?/, "")));
  const base4t = flags && flags.teen ? base4.map((t) => t.replace("나오거나, 평소와 달리 달래지지 않을 만큼 보채면", "나오면")) : base4;
  const base5 = flags && (flags.sibKind === "head" || flags.face) ? base4t.map((t) => t.startsWith("자해 행동이 나오는 동안에는") ? t + (flags.sibKind === "head" ? " 얼굴이나 머리를 반복해서 때리거나 박으면" : " 얼굴이나 머리를 반복해서 때리면") + " 눈이 다칠 수 있으므로, 진료 때 안과 검진도 함께 받아 보시는 편이 좋습니다." : t) : base4t;
  const list0 = flags && flags.elope && !flags.classElope ? [...base5, flags.teen ? ELOPE_SAFETY.parentTeen : ELOPE_SAFETY.parent] : base5;
  // 던지기·엎기가 없는 아이는 그 말을 빼고 (2026-12-09)
  const list = flags && flags.throwObj === false ? list0.map((t) => t.replace("남을 때리거나 밀치거나 물건을 던지거나 엎는 행동이", "남을 때리거나 밀치는 행동이")) : list0;
  const list2 = flags && flags.teen ? list.map(teenChild) : list;
  return (setting === "school" || setting === "pbs") ? list2.map(toSchoolParentText) : list2;
}


// 기능별 중재 라이브러리 — ABA 표준 4구성
const INTERVENTION_LIB = {
  attention: {
    hypothesis: (name, beh) => `${name}${K(name,"은","는")} 주변 어른이나 또래의 관심이 부족할 때 ${beh}을 통해 관심을 얻으려는 것으로 추정된다.`,
    antecedent: [
      "행동 발생과 관계없이 정해진 시간 간격(예: ____분마다)으로 미리 긍정적 관심을 주어, 관심을 얻으려 행동할 필요 자체를 줄인다 (비유관 관심, NCR). 제공 시점이 도전적 행동 직후와 겹치면 몇 초 미룬다.",
      "관심을 받을 수 있는 시점을 미리 예고한다. 예: '5분 동안 혼자 해 보고, 다 하면 선생님이 크게 칭찬해 줄게'로 예측 가능성을 높인다.",
      "칭찬할 바른 행동 목록을 미리 정해 두고, 그 행동이 나오는 즉시 구체적으로 언급할 수 있게 준비한다 (행동 특정적 칭찬). 예: '조용히 앉아서 기다렸구나!'",
      "관심 밀도가 낮아지는 시간대(치료사가 다른 아동을 지도하는 시간, 혼자 하는 활동 시간 등)를 파악해 그때 관심 제공 방법을 미리 계획한다.",
      "짝수업·그룹 수업에 참여하는 경우에는 도우미 역할을 맡겨, 또래의 긍정적 관심을 적절한 방식으로 얻을 기회를 만든다.",
      "바른 행동에 주는 관심이 꾸중보다 훨씬 많도록(4:1 이상) 계획하고, 도전적 행동에 대한 꾸중은 줄인다.",
    ],
    replacement: [
      "관심을 적절히 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: 손 들기, '봐 주세요' 말하기, 관심 요청 카드 건네기.",
      "관심 요청 행동은 도전적 행동보다 쉽고 빠르게 할 수 있는 형태(짧은 말·카드·손짓)로 정한다 (반응효율성).",
      "기다리는 방법을 함께 가르친다. 예: '기다리는 중' 카드를 쥐고 잠시 기다리면 관심을 제공한다 (지연 감내 훈련).",
      "요청 행동을 처음에는 촉구로 이끈 뒤 점차 용암해 스스로 하게 한다 (촉구 용암).",
      "적절한 관심 요청이 다양한 상황·사람에게 일반화되도록 여러 장면에서 연습한다.",
    ],
    consequence: [
      "도전적 행동에는 계획된 무관심(소거)을 적용한다 — 눈맞춤·말·표정 반응을 최소화한다. (단, 안전이 위협되면 최소한의 중립적 개입을 하며, 자해·공격·던지기가 있으면 적용 여부를 먼저 정한다.)",
      "적절한 관심 요청 행동에는 즉시 관심으로 반응한다 (대체행동 차별강화, DRA).",
      "도전적 행동이 없는 시간 간격에 관심을 제공한다 (타행동 차별강화, DRO). 간격은 현재 행동 빈도에 맞춰 짧게 시작해 점차 늘린다.",
      "소거 초기에 나타날 수 있는 소거 폭발(일시적 행동 증가)을 예상하고 일관되게 대응한다.",
      "도전적 행동이 멈춘 직후가 아니라 몇 초 뒤 나오는 적절한 행동에 관심을 주어, 행동을 멈추기만 해도 관심을 얻는다고 배우지 않게 한다.",
      "짝수업·그룹 수업에서는 또래가 도전적 행동에 반응하지 않도록, 하던 활동을 이어 가는 또래의 바른 행동을 함께 강화한다.",
    ],
  },
  escape: {
    hypothesis: (name, beh) => `${name}${K(name,"은","는")} 어렵거나 하기 싫은 과제·요구가 제시될 때 그 상황에서 벗어나기 위해 ${beh}을 보이는 것으로 추정된다.`,
    antecedent: [
      "잘 따르는 쉬운 지시 여러 개를 빠르게 연달아 제시해 각각 강화한 뒤 어려운 지시를 제시한다 (행동 관성: 고확률 지시 연속). 과제 난이도도 아동 수준에 맞게 조정한다.",
      "과제를 작게 나누고 중간에 계획된 짧은 휴식을 미리 넣는다 (과제 분할).",
      "선택 기회를 주어 통제감을 높이고 회피 동기를 낮춘다 (예: '퍼즐 먼저 할래, 색칠 먼저 할래?').",
      "시각적 일정표로 과제의 시작·끝·쉬는 시간을 예측 가능하게 한다 (예: '먼저-그다음' 카드).",
      "지루하거나 과도한 반복 과제를 줄이고, 아동의 흥미·강점을 과제에 반영한다 (과제 흥미도 조정).",
      "지시는 명확하고 간결하게 하되 예고한 뒤 제시하고, 완료 기준을 분명히 보여 준다.",
    ],
    replacement: [
      "적절하게 휴식을 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: '쉬고 싶어요' 카드 교환, '쉬어요' 말하기.",
      "도움을 요청하는 방법을 가르쳐, 어려울 때 회피 대신 '도와주세요' 카드나 말로 도움을 구하게 한다.",
      "휴식·도움 요청은 도전적 행동보다 쉽고 빠르게 할 수 있는 형태(카드 짚기·짧은 말)로 정한다 (반응효율성).",
      "휴식 요청이 자리 잡으면, 이후 요청할 때는 정해진 분량을 마친 뒤 쉬게 하고, 그 분량을 조금씩 늘린다 (지연 감내·요구 점진 증가).",
      "요청 행동을 처음에는 촉구로 이끈 뒤 점차 용암해 스스로 하게 한다 (촉구 용암).",
    ],
    consequence: [
      "도전적 행동으로는 과제에서 벗어나지 못하게 하되 (회피 소거), 미리 정해 둔 분량까지 이어 가게 하며, 신체 촉구가 필요하면 담당 BCBA가 보호자 동의를 받아 적용 여부·범위를 먼저 정한다. 자해·공격·던지기가 있으면 적용 여부·신체 개입 범위를 먼저 정한다.",
      "적절한 휴식·도움 요청과 과제 참여에는 휴식·강화를 제공하되 (대체행동 차별강화, DRA), 휴식 요청이 자리 잡은 뒤에는 정해진 분량을 마친 뒤 쉬게 한다.",
      "정해진 양의 과제를 완수하면 선호 활동을 제공한다 (프리맥 원리).",
      "도전적 행동이 없는 시간 간격마다 짧은 휴식이나 선호 활동을 제공한다 (타행동 차별강화, DRO). 간격은 현재 행동 빈도에 맞춰 짧게 시작해 점차 늘린다.",
      "회피 소거 적용 시 소거 폭발과 정서 반응을 예상하고, 촉구·난이도 조정을 병행해 좌절을 최소화한다.",
    ],
  },
  sensory: {
    hypothesis: (name, beh) => `${name}의 ${beh}은 특정 감각 자극 자체가 주는 만족 때문에 유지되는 것으로 추정된다 (자동강화). 주변 사람의 반응과 관계없이(혼자 있거나 할 일이 없을 때도) 나타나는지 관찰해 이 가설을 확인한다.`,
    antecedent: [
      "유사한 감각을 주는 적절한 대체 활동을 환경에 풍부하게 배치한다 (환경 풍부화). 예: 촉각 자극이면 촉감 놀잇감, 구강 자극이면 씹기 목걸이, 전정 자극이면 짐볼·흔들의자를 손 닿는 곳에 둔다.",
      "선호 감각 활동을 행동과 관계없이 정해진 시간에 제공한다 (비유관 강화, NCR). 예: ____분마다 ____분씩 감각 놀이를 일정에 넣어, 행동으로 자극을 얻을 필요 자체를 줄인다. 이때 도전적 행동 직후라면 감각 활동을 잠깐 미룬다.",
      "아동이 작업치료를 받고 있으면 보호자를 통해 담당 작업치료사의 의견을 확인해, 미리 제공하는 감각 활동의 종류와 시간에 반영한다.",
      "감각추구가 심해지는 선행조건(피곤·배고픔·소음·무료한 대기 시간 등)을 파악해 미리 조정한다 (동기조작, MO).",
      "과제·활동을 감각적으로 흥미롭게 구성해 몰입도를 높인다. 예: 촉감 교구, 움직임이 포함된 학습활동으로 자기자극의 필요를 낮춘다.",
      "자극이 단조로운 대기·전이 시간을 최소화하고, 비는 시간에 할 수 있는 감각 활동을 미리 정해 둔다.",
    ],
    replacement: [
      "사회적으로 수용 가능하고 유사한 감각을 얻는 대체행동을 가르친다 (기능적 등가 훈련). 예: 행동으로 얻던 감각(보기·듣기·만지기·입으로 느끼기·움직이기 등)과 비슷한 자극을 주는 도구를 쓰게 한다.",
      "감각 도구를 스스로 요청·사용하도록 지도한다 (기능적 의사소통 훈련, FCT). 처음에는 손 닿는 곳에 두어 쓰게 하고, 익숙해지면 아동의 의사소통 수준에 맞는 말·카드·몸짓으로 요청할 때 제공한다.",
      "대체행동이 도전적 행동만큼 쉽고 빠르게, 비슷하거나 더 큰 감각 만족을 주도록 조정한다 (반응효율성·강화의 질 확보).",
      "대체행동을 처음에는 촉구로 이끈 뒤 점차 용암해 스스로 하게 한다 (촉구 용암).",
    ],
    consequence: [
      "대체 감각 활동에 참여할 때 즉시·풍부하게 강화한다 (대체행동 차별강화, DRA).",
      "도전적 행동이 없는 시간 간격에 강화를 제공한다 (타행동 차별강화, DRO). 간격은 현재 행동 빈도에 맞춰 짧게 시작해 점차 늘린다.",
      "가능한 경우 그 행동이 주는 감각 자극을 차단·감소시킨다 (감각 소거). 예: 그 행동으로 생기는 소리·촉감·보이는 자극이 덜 생기도록 환경을 조정한다 — 반드시 안전 범위 내에서 하며, 자해 행동에는 적용 여부를 먼저 정한 뒤 적용한다.",
      "도전적 행동에는 감각적 결과를 최소화하고 반응을 중립적으로 유지한다 (관심·반응이 부가 강화가 되지 않도록).",
      "강화 효과를 유지하기 위해 대체 감각 활동의 종류를 주기적으로 바꿔 포화를 방지한다.",
      "※ 감각 자극 때문에 유지되는 부분은 관심을 끊는 방식의 소거로는 줄지 않고 감각 소거도 쓸 수 있는 범위가 좁으므로, 대체행동 교수와 환경 조정을 중심으로 운영한다.",
    ],
  },
  tangible: {
    hypothesis: (name, beh, fl) => fl && fl.grab ? `${name}${K(name,"은","는")} 또래나 다른 사람이 가진 물건·음식을 원할 때 이를 얻기 위해 ${beh}을 보이는 것으로 추정된다.` : `${name}${K(name,"은","는")} 원하는 물건·음식·활동을 얻지 못하거나 빼앗겼을 때 이를 얻기 위해 ${beh}을 보이는 것으로 추정된다.`,
    antecedent: [
      "선호물 이용 규칙과 시간을 시각적으로 미리 안내한다 (예: 타이머, '지금-다음' 카드).",
      "선호물 종료(전이) 전에 미리 예고하고, 다음에 다시 할 수 있음을 알려 준다 (전이 예고).",
      "선호물을 적절히 요청할 수 있는 기회를 하루 중 자주 만든다 (요청 기회 삽입).",
      "행동과 관계없이 정해진 시간마다 원하는 것을 미리 제공해 결핍 상태를 줄인다 (비유관 강화, NCR). 제공 시점이 도전적 행동 직후와 겹치면 몇 초 뒤에 제공한다.",
      "선호물을 둘러싼 갈등 상황(뺏김·순서 기다림)을 예측해, 순서표·차례 표시 등으로 미리 구조화한다.",
      "'안 돼요'만 반복하기보다, 언제·어떻게 얻을 수 있는지를 함께 알려 준다 (대안 제시).",
    ],
    replacement: [
      "원하는 것을 적절히 요청하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: 그림 교환(PECS), '주세요' 말하기, 요청 카드.",
      "'기다리기'를 단계적으로 가르친다 (지연 감내 훈련: 짧은 대기부터 시작해 점차 늘린다).",
      "'지금은 안 되지만 이따가 가능'을 이해하도록 시각 지원과 함께 지도한다 (지금-다음 전략).",
      "차례 지키기·나눠 쓰기 등 사회적 기술을 함께 가르친다 (또래 상황 대비).",
      "요청 행동을 처음에는 촉구로 이끈 뒤 점차 용암해 스스로 하게 한다 (촉구 용암).",
    ],
    consequence: [
      "도전적 행동으로는 원하는 물건을 얻지 못하게 한다 (소거: 행동 후 선호물을 제공하지 않는다). 자해·공격·던지기가 있으면 적용 여부·신체 개입 범위를 먼저 정한다.",
      "적절한 요청에는 즉시 선호물을 제공한다 (대체행동 차별강화, DRA). 요청이 자리 잡으면 '지금은 안 되지만 이따가'와 기다리기를 점차 섞어, 요청할 때마다 바로 얻지는 못하는 상황에도 익숙해지게 한다. 원하는 것이 다른 아동이 쓰고 있는 물건이면 그 아동에게 '빌려줘'라고 요청하고 차례를 기다리게 하며, 사용 시간이 정해진 물건(예: 태블릿·영상)은 정한 시간 안에서만 바로 제공하고 그 밖에는 언제 쓸 수 있는지 알려 준다.",
      "정해진 시간 동안 도전적 행동 없이 기다리면 선호물을 제공한다 (타행동 차별강화, DRO).",
      "소거 초기의 소거 폭발을 예상하고 일관되게 대응한다.",
    ],
  },
  physical: {
    hypothesis: (name, beh) => `${name}의 ${beh}은 신체적 불편·통증 등 내부의 고통에서 벗어나기 위한 것으로 추정된다 (자동 부적강화). 특정 신체 부위와 관련되는지, 컨디션이 나쁜 날 늘어나는지 관찰해 이 가설을 확인한다.`,
    antecedent: [
      "가장 먼저 보호자에게 소아청소년과·치과·이비인후과 등의 진료를 권해 통증·질환(중이염, 치통, 변비 같은 위장 문제, 두통, 알레르기 등)·수면·투약 부작용 여부를 의료진에게 확인받도록 한다.",
      "통증·불편이 심해지는 조건을 기록·파악한다 (예: 특정 시간대, 식사 전후, 수면 부족, 특정 자세·소음). ABC 기록에 신체 상태·컨디션을 함께 남긴다.",
      "확인된 불편 요인을 미리 조정한다. 예: 배고픔·갈증·피로·과열·소음 등 생리적 불편을 사전에 해소하고, 규칙적인 식사·수면·휴식 리듬을 확보한다.",
      "통증이 예상되는 상황(치료·처치·특정 활동) 전에는 예고와 진정 지원을 제공해 불필요한 각성을 낮춘다.",
      "보호자를 통해 의료진의 통증 관리 계획(투약 시간, 처치 방법)을 확인해 일과에 반영한다.",
    ],
    replacement: [
      "불편·아픔을 적절히 표현하는 방법을 가르친다 (기능적 의사소통 훈련, FCT). 예: '아파요'·'도와주세요' 말하기·카드, 아픈 부위 가리키기, '얼마나 아파요?' 그림 카드로 아픈 정도 알리기.",
      "아동이 불편을 알리면 즉시 확인·지원해, 도전적 행동 대신 표현으로 도움을 얻는 법을 배우게 한다 (반응효율성).",
      "스스로 진정·완화하는 방법을 지도한다. 예: 조용한 공간으로 이동, 심호흡, 편안한 자세 취하기 (단, 통증 자체는 의료적으로 다룬다).",
      "표현 행동을 처음에는 촉구로 이끈 뒤 점차 용암해 스스로 하게 한다 (촉구 용암).",
    ],
    consequence: [
      // ※ 문장은 맨 위로 (원장 승인 2026-12-01)
      "※ 통증·신체 불편이 원인으로 의심되는 동안에는 어떤 소거 절차도 적용하지 않는다 (실제 통증을 방치할 위험).",
      "불편을 적절히 표현하면 즉시 확인하고 필요한 지원(휴식·위로, 필요하면 응급처치와 보호자 연락)을 제공한다 (대체행동 차별강화, DRA).",
      "도전적 행동에 벌로 대응하지 않는다. 통증 신호일 수 있으므로, 안전을 확보하고 불편 원인을 확인하는 방향으로 반응한다.",
      "통증·불편 정도와 도전적 행동의 관계를 지속적으로 기록해 보호자를 통해 의료진과 공유한다.",
      "의학적 원인이 확인·조절된 뒤에도 행동이 남으면, 그때 다른 기능(감각·회피·관심 등)에 대한 재평가를 실시한다.",
    ],
  },
};

// ══════════════════════════════════════════════
//  학교(PBS) 전용 중재 라이브러리
//  전제: 교사 1명이 학급 전체 담당 → 1:1 개별교수·즉각개입 어려움
//  → 선행중재(예방)·환경세팅·또래/학급차원·자기관리 중심으로 구성
// ══════════════════════════════════════════════
const INTERVENTION_LIB_SCHOOL = {
  attention: {
    hypothesis: (name, beh) => `${name}${K(name,"은","는")} 교실에서 교사나 또래의 관심이 부족할 때 ${beh}을 통해 관심을 얻으려는 것으로 추정된다. 학급 전체를 지도하는 교사가 개별 관심을 주기 어려운 상황에서 이 행동이 더 자주 나타날 수 있다.`,
    antecedent: [
      "수업 중 정기적으로 관심을 주는 시점을 미리 정한다 (예: 순회지도 동선에 이 학생 좌석을 포함, 활동 전환마다 짧게 눈맞춤·격려). 그 시점이 도전적 행동 직후와 겹치면 몇 초 미룬다.",
      "교사와 가까운 좌석에 배치하고, 바르게 참여할 때 자연스럽게 관심을 받을 수 있게 한다.",
      "'도우미 역할'(칠판 정리, 유인물 배부 등)을 부여해 적절한 방식으로 관심·인정을 얻을 기회를 만든다.",
      "1:1 개별 개입이 어려우므로, 학급 전체 규칙에 '바르게 참여하면 관심' 원칙을 포함해 예측 가능하게 한다.",
    ],
    replacement: [
      "관심이 필요할 때 적절히 요청하는 방법을 가르친다 (예: 관심 요청 카드를 책상에 붙이기, 손 들기, 정해진 신호).",
      "또래 짝(버디)을 지정해, 교사가 즉시 반응하지 못할 때 또래의 긍정적 관심으로 보완한다 (또래 매개 지원).",
    ],
    consequence: [
      "도전적 행동에는 계획된 무관심으로 대응하며, 안전이나 수업 진행 때문에 개입이 꼭 필요할 때만 짧은 비언어적 신호를 쓴다. (단, 자신이나 또래를 다치게 하는 행동이면 먼저 안전을 확보하고 또래를 보호하며, 적용 여부는 PBS 자문위원과 먼저 정한다.)",
      "관심 요청 신호(카드·손 들기·정해 둔 신호)를 보내면 정해 둔 방식(눈맞춤·끄덕임·짧은 말)으로 바로 응답한다 (대체행동 차별강화, DRA).",
      "바르게 참여하는 순간을 놓치지 않고 즉시 구체적으로 칭찬한다 (행동 특정적 칭찬 — 학급 전체에도 모델이 됨). 다만 도전적 행동이 멈춘 바로 그 순간이 아니라 잠시 뒤 나오는 바른 행동을 칭찬해 '행동 후 멈추기 → 관심'이 학습되지 않게 한다.",
      "물건·활동 강화물을 그때그때 주기 어려우므로, 바른 행동 직후 토큰·스티커를 주고 정해진 개수를 모으면 미리 정한 강화물로 바꾸게 한다.",
      "학급 전체에 '친구가 수업 중 큰 소리를 내거나 돌발 행동을 하면 쳐다보거나 따라 하지 않고 하던 일을 계속하기(다칠 것 같으면 선생님이 미리 정해 준 안전한 자리로 옮기기)'를 가르치고 지킨 것을 함께 인정한다. 버디는 함께 활동하는 역할만 맡고 행동을 제지하지 않게 한다.",
    ],
  },
  escape: {
    hypothesis: (name, beh) => `${name}${K(name,"은","는")} 수업 과제가 어렵거나 길게 느껴질 때 그 상황에서 벗어나기 위해 ${beh}을 보이는 것으로 추정된다. 학급 전체 과제가 이 학생 수준보다 길거나 어려울 때 회피 동기가 커질 수 있다.`,
    antecedent: [
      "과제를 작은 단위로 나누고, 완료 지점을 시각적으로 표시한다 (예: 체크리스트, '여기까지' 표시).",
      "이 학생에게는 분량·난이도를 사전에 조정한 과제를 준비한다 (수정된 과제, 또래와 다른 양이어도 무방).",
      "수업 일과와 과제 순서를 시각적 일정표로 제시해 예측 가능성을 높인다.",
      "쉬운 지시·과제를 연달아 제시해 성공 경험을 준 뒤 어려운 과제로 넘어간다 (행동 관성: 고확률 지시 연속).",
      "'쉬고 싶어요' 카드로 잠깐 쉬기를 요청할 수 있게 하되 (교실 안에서 허용된 방식으로), 처음에는 요청할 때마다 받아 주고 자리 잡으면 정해 둔 횟수·시간 안에서 받는다.",
    ],
    replacement: [
      "적절히 도움·휴식을 요청하는 방법을 가르친다 (예: '도와주세요'·'쉬고 싶어요'가 그려진 도움 요청 카드를 책상 위에 붙여 두고 짚기).",
      "요청 시 짧은 휴식이나 대안 과제를 허용해, 도전적 행동보다 요청이 더 쉽게 통하도록 만든다.",
      "휴식 요청이 자리 잡으면 정해진 분량을 마친 뒤 쉬게 하고, 그 분량을 조금씩 늘린다 (지연 감내·요구 점진 증가).",
    ],
    consequence: [
      "가능한 범위에서 도전적 행동으로 과제를 완전히 회피하지는 못하게 한다 (예: 말·몸짓·시범으로 도와서라도 최소한 참여한 뒤 종료하고, 신체 촉구는 PBS 자문위원과 정한 경우에만 쓴다). 분량 조정은 행동이 나온 직후가 아니라 미리 정해 둔다.",
      "적절한 요청·참여에는 휴식·강화를 주되 (대체행동 차별강화, DRA), 휴식 요청이 자리 잡은 뒤에는 정해진 분량을 마친 뒤 쉬게 한다.",
      "정해진 분량을 마치면 선호 활동을 하게 하며(프리맥 원리), 학급 공통 규칙으로 운영한다.",
      "교사마다 반응이 달라지기 쉬우므로, 담임·교과교사 등 이 학생을 맡는 교직원이 대응 방식을 미리 통일해 둔다.",
    ],
  },
  sensory: {
    hypothesis: (name, beh) => `${name}의 ${beh}은 특정 감각 자극 자체가 주는 만족 때문에 유지되는 것으로 추정된다 (자동강화). 주변 사람의 반응과 관계없이 나타나는지 관찰해 이 가설을 확인한다. 수업 중 자극이 단조롭거나 대기 시간이 길 때 더 나타날 수 있다.`,
    antecedent: [
      "수업 중 사용할 수 있는 조용한 감각 도구를 허용한다 (예: 피젯토이, 무릎담요, 씹기 목걸이 — 수업에 방해되지 않는 것으로).",
      "대기·전이 시간을 줄이고, 할 일을 명확히 주어 '빈 시간'을 최소화한다.",
      "쉬는 시간이나 정해진 시점에 행동과 관계없이 감각 활동을 미리 할 수 있게 한다 (비유관 강화, NCR).",
      "좌석 위치·조명·소음 등 교실 환경에서 과잉·과소 자극 요인을 조정한다.",
      "도전적 행동이 적은 시간대·상황을 파악해, 그 조건을 수업 전반으로 확대 적용한다.",
    ],
    replacement: [
      "수업에 방해되지 않으면서 비슷한 감각을 얻는 대체행동을 가르친다 (예: 행동으로 얻던 감각을 허용된 시간·장소에서 조용한 도구로 얻게 한다).",
      "감각 도구 사용 규칙(언제·어떻게)을 명확히 정해 자기관리로 연결하며, 처음에는 도구를 손 닿는 곳에 두어 쓰게 하고 익숙해지면 말·카드·몸짓으로 요청할 때 제공한다.",
    ],
    consequence: [
      "대체 도구를 적절히 사용할 때 인정·강화한다 (대체행동 차별강화, DRA).",
      "도전적 행동에는 중립적으로 반응해 관심이 더해지지 않게 하되, 감각 자극으로 유지되는 행동은 관심을 줄이는 것만으로는 줄지 않으므로 환경 조정과 대체 도구 제공을 중심으로 운영한다.",
    ],
  },
  tangible: {
    hypothesis: (name, beh, fl) => fl && fl.grab ? `${name}${K(name,"은","는")} 다른 학생이 가진 물건·음식을 원할 때 이를 얻기 위해 ${beh}을 보이는 것으로 추정된다.` : `${name}${K(name,"은","는")} 원하는 물건·활동을 얻지 못하거나 순서를 기다려야 할 때 ${beh}을 보이는 것으로 추정된다.`,
    antecedent: [
      "차례·이용 규칙을 시각적으로 명확히 안내한다 (예: 순서표, 타이머, '누구 차례일까?' 차례 표시판).",
      "전이(활동 종료) 전에 예고하고, 다음 이용 시점을 알려 준다.",
      "선호 물건·활동을 적절히 요청하거나 차례를 기다릴 기회를 자주 만든다.",
      "공유 자원은 순서표·시간표로 구조화해 갈등 상황 자체를 예방한다.",
    ],
    replacement: [
      "원하는 것을 적절히 요청하고 기다리는 방법을 가르친다 (예: 요청 카드, 기다리기 토큰판).",
      "짧은 기다림부터 점차 늘려 지연을 견디는 힘을 기른다 (지연 감내 훈련).",
    ],
    consequence: [
      "도전적 행동으로는 원하는 것을 얻지 못하게 하며, 학급 규칙으로 일관되게 적용한다.",
      "적절한 요청·기다림에는 약속대로 선호물·차례를 제공한다 (대체행동 차별강화, DRA). 처음에는 요청할 때마다 제공하고, 요청이 자리 잡으면 기다리기를 점차 섞는다. 다른 학생이 쓰고 있는 물건이면 '빌려줘'라고 요청하고 차례를 기다리게 하며, 사용 시간이 정해진 물건(예: 태블릿·영상)은 정한 시간 안에서만 제공하고 그 밖에는 언제 쓸 수 있는지 알려 준다.",
      "차례를 잘 지키거나 기다린 것을 학급 차원에서 인정·강화한다.",
    ],
  },
  physical: {
    hypothesis: (name, beh) => `${name}의 ${beh}은 신체적 불편·통증 등 내부의 고통에서 벗어나기 위한 것으로 추정된다 (자동 부적강화). 컨디션이 나쁜 날 늘어나는지, 특정 신체 부위와 관련되는지 관찰해 이 가설을 확인한다.`,
    antecedent: [
      "먼저 보호자에게 진료를 권하고 보건교사와 협력해 의학적 원인(통증·질환·수면·투약) 확인을 돕는다. 확인을 기다리는 동안에도 표현 지도와 환경 조정은 함께 진행한다.",
      "불편이 심해지는 조건(특정 시간대, 식사·수면 상태, 자세, 소음 등)을 관찰·기록해 보호자·보건교사와 공유한다.",
      "확인된 생리적 불편(배고픔·피로·과열·갈증 등)을 학급 일과에서 미리 조정한다 (수분·간식·휴식 시간 확보, 자리·환경 조정).",
      "보건실 이용·휴식 절차를 미리 정해 두어, 불편할 때 안전하게 쉴 수 있게 한다.",
    ],
    replacement: [
      "불편·아픔을 적절히 알리는 방법을 가르친다 (예: '아파요'·'보건실 가고 싶어요' 카드·손신호, 아픈 부위 가리키기).",
      "학생이 불편을 알리면 즉시 확인하고 보건실 이용 등 지원으로 연결하되, 과제 중에만 보건실 요청이 반복되면 그 상황을 기록해 PBS 자문위원과 함께 살핀다.",
    ],
    consequence: [
      "불편을 적절히 표현하면 즉시 확인·지원한다 (대체행동 차별강화, DRA). 도전적 행동에 벌로 대응하지 않는다.",
      "통증 신호일 수 있으므로 소거 절차를 적용하지 않고, 안전 확보와 원인 확인을 우선한다.",
      "행동과 신체 상태의 관계를 기록해 보호자·보건교사와 공유하고(의료진에게는 보호자를 통해 전달), 의학적 원인이 배제된 뒤 기능을 재평가한다.",
    ],
  },
};

// 완료된 평가들 → 통합 기능 집계 (가장 우세한 기능 판정)
function aggregateFunction(assessments) {
  if (!assessments || assessments.length === 0) return null;
  const tally = { attention: 0, escape: 0, sensory: 0, tangible: 0, physical: 0 }; // 1위 표수(기존 호환)
  const scoreSum = { attention: 0, escape: 0, sensory: 0, tangible: 0, physical: 0 }; // 정규화 점수 합
  const detail = []; // 각 평가별 top 기능

  assessments.forEach((a) => {
    // 모든 기능이 0점인 평가는 판정에서 뺀다 (0점인데 주요 기능으로 잡히지 않게)
    const info = asmtTopInfo(a);
    if (info.zero) { detail.push({ scale: a.scaleId, func: null, raw: "판정 불가(모든 기능 0점)", zero: true }); return; }
    // 1위 기능 집계 (기존 호환). 동점이면 동점인 기능 모두 표시
    const ufs = a.top ? [].concat(FUNC_UNIFY[a.top.f] || []) : [];
    if (ufs.length) {
      ufs.forEach((uf) => { tally[uf] += 1; });
      detail.push({ scale: a.scaleId, func: ufs[0], funcs: ufs, raw: info.tie ? `${info.label} (동점)` : a.top.name, tie: !!info.tie || ufs.length > 1 });
    }

    // 모든 기능 점수를 통합축으로 합산 (정규화: 각 평가 내 최고점=1 기준)
    if (a.results && a.results.length) {
      const maxSum = Math.max(...a.results.map((r) => r.sum), 1);
      a.results.forEach((r) => {
        [].concat(FUNC_UNIFY[r.f] || []).forEach((u) => { scoreSum[u] += r.sum / maxSum; }); // 0~1 정규화 후 누적
      });
    }
  });

  // 점수 기반 순위 (주기능 및 1차/2차/별도 계층 판정의 단일 기준)
  const scoreRanked = Object.entries(scoreSum)
    .filter(([, v]) => v > 0)
    .sort((x, y) => y[1] - x[1]);

  // 주기능: 점수(scoreSum) 1위로 통일 (tier 1차와 항상 일치)
  const primary = scoreRanked.length ? scoreRanked[0][0] : null;

  // 1위 표수 순위 (참고용, 기존 호환)
  const ranked = Object.entries(tally).sort((x, y) => y[1] - x[1]);

  // 계층 분류: 최고점 대비 비율로 판정
  const topScore = scoreRanked.length ? scoreRanked[0][1] : 0;
  const tiers = scoreRanked.map(([f, v], i) => {
    let tier;
    if (i === 0) tier = "primary";
    else if (v >= topScore * 0.6) tier = "secondary"; // 최고의 60% 이상이면 부기능
    else if (v >= topScore * 0.3) tier = "tertiary";  // 30~60%면 별도기능
    else tier = "minor";
    return { func: f, score: v, ratio: topScore ? v / topScore : 0, tier };
  });

  // 주기능이 모호한가: 2위 점수가 1위의 90% 이상이면 동점에 가까움 → 사용자 확인 권장
  const secondScore = scoreRanked.length > 1 ? scoreRanked[1][1] : 0;
  const ambiguous = topScore > 0 && secondScore >= topScore * 0.9;
  const ambiguousFuncs = ambiguous
    ? scoreRanked.filter(([, v]) => v >= topScore * 0.9).map(([f]) => f)
    : [];

  // 점수가 비슷한 기능들은 순서로 1·2차를 가르지 않고 함께 1차로 표시
  if (ambiguous) tiers.forEach((t) => { if (ambiguousFuncs.includes(t.func)) t.tier = "primary"; });

  return { primary, tally, detail, ranked, scoreSum, scoreRanked, tiers, topScore, ambiguous, ambiguousFuncs };
}

// BIP 생성 (템플릿 조합) — setting: 'center' | 'pbs'
// secondaryFuncs: 함께 작용하는 2차 기능들 → 그 기능의 선행 앞 3개와 대체 2개(가르치기 + 요청하면 들어주기)를 "[2차·○○]" 표시로 덧붙인다.
// 후속결과는 1차 기능 것만 쓴다(소거 절차끼리 부딪치지 않게). 단 2차가 신체·통증이거나 관심↔회피 조합이면 부딪힘을 막는 한 줄을 덧붙인다.
// 침 뱉기는 사람을 향했을 때만 공격으로 본다 (같은 글 안에 '선생님·친구·얼굴·쪽으로·에게' 등이 함께 있을 때)
function spitAtPerson(texts) {
  return (texts || []).some((t) => {
    const x = String(t || "");
    return /침\s*(을\s*)?뱉/.test(x) && /(선생님|교사|친구|또래|사람|어른|엄마|아빠|동생|형|누나|언니|오빠|얼굴|쪽으로|에게|한테|향해)/.test(x);
  });
}
function stripHarmClause(t) {
  return String(t)
    .replace(/을 하며,\s*자해·공격·던지기가 있으면 적용 여부를 먼저 정한다\.\)/, "을 한다.)") // 센터 관심 줄: 아래 줄보다 먼저 처리
    .replace(/\s*자해·공격·던지기가 있으면[^.]*\./, "")
    .replace(/\s*\(단, 자신이나 또래를 다치게 하는 행동이면[^)]*\)/, "")
    .replace(/에서 하며, 자해 행동에는 적용 여부를 먼저 정한 뒤 적용한다\./, "에서 한다.") // 감각 소거 줄: ※ 문장과 겹침
    .trim();
}
const HARM_RE = /(때리|때림|꼬집|깨물|물기|물어|물음|박기|박음|박아|긁|던지|던짐|발로 차|차기|밀치|할퀴|자해|공격|머리카락|뜯|부수|부숨|부서|부러뜨|깨뜨|깨부|찢|파괴|엎|때려|때렸|때린|팼|폭행|구타|깨묾|깨뭄|깨문|할큄|할퀸|할켜|할켰|밀침|밀쳐|밀쳤|떠밀|들이받|박치기|머리채|헤드\s*뱅|걷어차|걷어참|걷어찼|주먹질|발길질|손찌검|타해|던진|던져|던졌|(^|\s|을|를)(문다|무는)|(머리|얼굴|뺨|뒤통수)\s*(을|를)?\s*(치기|쳐(?!다)|쳤|침(?=$|[^가-힣]))|(머리|이마|얼굴|몸)\S*\s*([가-힣]+에\s*)?([가-힣]+\s+)?찧|멱살|발로\s*찼)/; // 물건 부수기·엎기도 공격으로 봄. 줄여 쓴 말(밀침·깨묾 등)도 알아봄 (원장 승인 2026-12-08)
// 자기 몸에 하는 행동(자해)과 남·물건에 하는 행동(공격)을 나눈다. 둘 다 안 보이거나 둘 다 보이면 둘 다로 본다 (원장 승인 2026-12-08)
const HURT_V = "(때리|때림|때린|때려|때렸|때릴|치고|친다|쳐서|쳤|깨물|깨묾|깨문|물어|물고|물기|물음|무는|물었|문다|물려|긁|할퀴|할큄|할퀸|꼬집|뜯|찧|부딪|박기|박음|박는|박아|박고|박거나|박았|찌르|찌름|찌른|찔러|찔렀|차고|찬다|차기|차서|찼|발길질|주먹질|밀어|밀고|밀치|밀침|밀었|민다|잡아당|당기|뽑|들이받|휘두|조르|조름|졸라|던지|던짐|던진|던져|던졌|부수|부숴|부쉈|부순|패요|패는|팼|팸|깨뭄|할켜|할켰|갈겨|갈김|쳐요|쳐(?!다)|후비|후빔|후벼|떼서|떼어|비빔|비벼|누름|누르|씹어|씹음|꺾|빰|빨아|날림|날려|침(?=$|[^가-힣])|참(?=$|[^가-힣]))";
const BODY = "(몸|머리|얼굴|손|손등|손가락|손목|팔|팔뚝|다리|뺨|귀|이마|배|허벅지|입술|눈|피부|목|가슴|어깨|무릎|볼|코|엉덩이|발|혀|입안|볼살|대가리|머리털|눈썹|속눈썹|팔목|손날|손바닥|엄지|눈알)";
// 자기 몸에 하는 행동(자해) 단서: 행동 말까지 한 덩어리로 찾는다
const SIB_SPANS = [
  /자해\S*/g,
  // '자기 (오른쪽) 머리를 때림'처럼 자기 바로 뒤에 몸 부위가 올 때만 ('자기 차례가 아니면 팔을…'은 아님)
  new RegExp("(^|[^가-힣])(자기|자신|스스로)(의)?\\s*((오른쪽|왼쪽|양쪽|한쪽|두|옆|위|아래|앞|뒤|" + BODY.slice(1, -1) + ")\\s+)*" + BODY + "(을|를|도|에)?\\s*(\\S+\\s+)?\\S*" + HURT_V + "\\S*", "g"),
  /머리\s*(를)?\s*([가-힣]+(에|에다)\s*)?([가-힣]+\s+)?\S*(박|부딪|찧)\S*/g, // '머리로 ○○를 박음'(박치기)은 자해로 보지 않음
  /([가-힣]+에\s*)?몸\s*(을|를)\s*(\S+\s+)?\S*던\S*/g, // 바닥에 몸을 (내)던짐
  /((머리|이마)로\s*(벽|바닥|책상|문|창문|유리)\S*|(벽|바닥|책상|문|창문|유리)(을|를)\s*(머리|이마)로)\s*\S*(박|찧|부딪|들이받)\S*/g, // 머리로 벽을 박음
  /(벽|바닥|책상|문|창문|유리)에\s*(머리|이마)\S*\s*(\S*(박|부딪|찧)\S*)?/g,
  /(손등|손가락|손목|손|팔|팔뚝|주먹)\s*(을|를)?\s*입에\s*넣\S*(\s*(깨물|깨묾|물)\S*)?/g,
  /(손등|손가락|손목|입술|팔뚝)\s*(을|를)?\s*(깨물|깨묾|물|뜯|긁)\S*/g,
  /(손톱|피부|입술)\s*(을|를)?\s*(뜯|물|긁)\S*/g,
  /눈\s*(을)?\s*찌\S*/g,
];
// 위 목록 다음에 보는 일반 단서: 몸 부위 + 다치게 하는 말 (예: 얼굴을 때림). 앞말로 자기 몸인지 확인한다
const SIB_GENERIC = () => new RegExp("(^|[^가-힣])(" + BODY.slice(1, -1) + "|종아리|정강이|뒤통수|턱|발목|딱지|상처|머리카락)(?=을|를|도|\\s|$)(을|를|도)?\\s*(\\S+\\s+){0,3}?\\S*" + HURT_V + "\\S*", "g");
// 남·물건을 '~를/~에게' 다치게 함 (몸 부위·자기 말이 아닌 낱말). 자해 체크인데 이런 글이 보이면 둘 다로 둔다
const OTHER_OBJ = () => new RegExp("([가-힣A-Za-z0-9]+)(을|를|에게|한테|께)\\s*(\\S+\\s+){0,2}?\\S*" + HURT_V, "g");
const SIB_SELF_WORD = new RegExp("(^|[^가-힣])(자기|자신|스스로|본인)(\\s*자신)?\\s*(을|를|도)?\\s*(\\S+\\s+)?\\S*" + HURT_V + "\\S*", "g"); // 자기를 때림, 스스로 때림
const OTHER_BODY_RE = () => new RegExp("(^|[^가-힣])[가-힣]*" + PERSON + "(들)?(의)?\\s*" + BODY + "(?![가-힣]*\\s*(으로|로)\\s)", "");
const SIB_EN = /(self[- ]?injur|head ?bang|hand ?bit|(^|[^a-z])SIB([^a-z]|$))/i;
// FAST 앞장의 행동 종류 체크 이름 (나누기 판단에서 글로는 보지 않음)
const BEH_BOX_RE = /(공격성|자해행동|상동행동|파괴행동|기타)\s*\([A-Za-z -]+\)/g;
// 남·물건에 하는 행동(공격) 단서. 단어 앞이 한글이면 다른 말의 일부로 본다(예: 인형). '아이·아동·학생 + 몸 부위'는 자기 아이를 부르는 말일 수 있어 쓰지 않는다
const PERSON = "(친구|또래|동생|형|형아|누나|언니|오빠|아이|아기|사람|학생|아동|선생님|쌤|교사|치료사|실무사|실무원|원장|담임|엄마|아빠|부모님?|할머니|할아버지|삼촌|이모|고모|짝꿍|어른|상대방?|타인)";
const AGGR_SPANS = [
  /(공격|타해|주먹을\s*날|구겨|폭력|폭행|구타|손찌검|꿀밤|헤딩|뚜까|두들겨|넘어뜨|망가뜨|깨요|깸|깼|깨짐|깨져|갈겨|갈김|던지|던짐|던진|던져|던졌|부수|부숨|부서|부숴|부쉈|부순|부러뜨|깨뜨|깨부|찢|파괴|뒤엎|엎(?!드)|발로|발길질|주먹질|밀치|밀침|휘두)\S*/g,
  /침\s*(을\s*)?뱉\S*/g,
  /(박치기|머리채|들이받)\S*/g,
  // 물건을 밀어 떨어뜨리거나 차기 (예: 교재를 밀어 떨어뜨림)
  /[가-힣]+(을|를)\s+(밀어|밀고|밀쳐|차고|차서|찬다|떨어뜨)\S*(\s+떨어뜨\S*)?/g,
  new RegExp("(^|[^가-힣])" + PERSON + "(들)?(을|를|에게|한테|도)(\\s+\\S+){0,3}?\\s*\\S*" + HURT_V + "\\S*", "g"),
  new RegExp("(^|[^가-힣])(?!아이|아동|학생)" + PERSON + "(들)?(의)?\\s+(" + BODY.slice(1, -1) + "|머리카락)?\\S*(\\s+\\S+){0,2}?\\s*\\S*" + HURT_V + "\\S*", "g"),
];
// 치다·밀다·차다·밟다처럼 놀이에도 쓰는 말은 사람이나 몸 부위를 향할 때만 자해·공격으로 본다 (예: 친구를 침, 머리를 쳐요 / 박수를 침·그네를 밀어는 아님)
const HARM_V_END = "(?=$|[^가-힣])";
const HARM_OBJ_RE = new RegExp("(^|[^가-힣])(" + PERSON.slice(1, -1) + "|" + BODY.slice(1, -1) + "|머리카락)(들)?(을|를|에게|한테|도)?\\s+([가-힣]+\\s+)?(세게\\s*|툭\\s*|쿵쿵\\s*)?(쳤|쳐(?!다)|침(?!\\s*(묻|흘|뱉|닦|이|을|범|착|묵|대))" + HARM_V_END + "|치기|치고|친다|밀었|민다|밀쳐|찬다|찼다|찼어|조르|조름|졸라|박았|박는|박고|부딪|묾|물려|꺾)");
// 묻기·찌르기는 사람을 향하거나(친구를 물었다) 눈을 찌를 때만 (질문을 물었다·찰흙 찌르기는 아님)
const HARM_PERSON_RE = new RegExp("(^|[^가-힣])" + PERSON + "(들)?((을|를)\\s*([가-힣]+\\s+)?|\\s+(" + BODY.slice(1, -1) + "|머리카락|옷|정강이|종아리)(을|를|도)?\\s*|\\s+)(물었|찌르|찌름|찔러|찔렀|밟|밀어(?!\\s*주)|밀기|밀고|밀쳐|꺾|넘어뜨|잡아당(?!기며|기면서|겨\\s*가|기고\\s*가)|발로\\s*(참|찼)|참" + HARM_V_END + ")|(^|[^가-힣])(눈|눈알)\\s*(을|를)?\\s*(찌르|찌름|찔러|찔렀|누르|누름)");
// '머리 쿵쿵'처럼 줄여 쓴 표현도 다칠 수 있는 행동으로 본다 (2026-12-09 흐트러진 표현 점검)
const HARM_EXTRA_RE = /(머리|이마)[^.,]{0,8}쿵/;
const harmText = (t0) => { const t = String(t0 || "").replace(/엎질|엎지르/g, "쏟"); return HARM_RE.test(t) || HARM_OBJ_RE.test(t) || HARM_PERSON_RE.test(t) || HARM_EXTRA_RE.test(t); }; // '물 엎지르기'는 다치게 하는 행동이 아님
const OTHERS_BODY = new RegExp("(^|[^가-힣])" + PERSON + "(들)?(의)?[ \\t]*$");
// 자해 단서 바로 앞 낱말이 이름·사람·물건처럼 보이면(예: 할머니 손등, 인형 머리, 엄마 얼굴에 머리를) 자기 몸으로 확정하지 않는다
const SELF_PREV_OK = /^(왼쪽|오른쪽|양쪽|한쪽|두|양|자기|자신|스스로|혼자|계속|자꾸|세게|쿵쿵|심하게|가끔|자주|또|다시)$|(은|는|이|가|면|고|서|며|도|로|에|에서|때|중|게|면서|다가|해도)$/;
const OTHER_BEFORE = new RegExp("(^|[^가-힣])[가-힣]*" + PERSON + "(들)?(을|를|에게|한테|의|\\s+" + BODY + "(을|를|에|의))|[가-힣]{2,}\\s+" + BODY + "(을|를|에)");
const MOD_WORDS = /^(왼쪽|오른쪽|양쪽|한쪽|두|양|자기|자신|스스로)$/;
function selfSpanOk(str, at) {
  const before = str.slice(0, at);
  const sent = before.slice(Math.max(before.lastIndexOf("."), before.lastIndexOf("!"), before.lastIndexOf("?"), before.lastIndexOf("\n")) + 1);
  const prev = (sent.trim().split(/\s+/).pop() || "").replace(/[^가-힣A-Za-z0-9]/g, "");
  if (prev && !SELF_PREV_OK.test(prev)) return false;
  if (new RegExp(BODY.slice(0, -1) + "|" + PERSON.slice(1)).test(prev) && /에$/.test(prev)) return false; // '엄마 얼굴에 머리를'
  const m = sent.match(OTHER_BEFORE);
  if (m && !MOD_WORDS.test((m[0].trim().split(/\s+/)[0] || ""))) return false; // 앞에 '선생님 팔을 잡고', '엄마 손을 끌어와' 등
  return true;
}
// 자해·공격 나누기 (원장 승인 2026-12-08)
// FAST 앞장에서 '자해행동'만 체크했으면 자해 문장만, '공격성'·'파괴행동'만 체크했으면 공격 문장만 넣는다.
// 다만 표적행동 글에 반대쪽 행동이 보이면(조금이라도 의심되면) 둘 다로 둔다. 체크가 없거나 둘 다 체크했으면 예전처럼 둘 다.
function harmKinds(texts, spit, boxes) {
  const box = (boxes || []).join(" ");
  const selfBox = /자해행동/.test(box), aggrBox = /공격성|파괴행동/.test(box);
  const both = { sib: true, aggr: true };
  if (selfBox && aggrBox) return both; // 체크가 없으면 적힌 행동 글로 나눈다 (원장 결정 2026-12-09)
  // 글이 아주 길거나 띄어쓰기 없이 길게 붙어 있으면 계산이 느려질 수 있어 예전처럼 둘 다로 둔다
  const all = texts.map((x) => String(x || "")).join(" ");
  if (all.length > 1500 || /\S{80,}/.test(all)) return both;
  // ownSelf: 자기 몸일 수 있는 행동이 보임 / otherAggr: 남·물건에 하는 행동일 수 있는 것이 보임 (둘 다 넉넉하게 잡는다)
  let ownSelf = false, otherAggr = !!spit;
  const PERSON_END = new RegExp("(?!아이$|아동$|학생$)" + "[가-힣]*" + PERSON + "(들)?$"); // '아이 머리'는 자기 아이를 부르는 말일 수 있음
  texts.forEach((x) => {
    let t = String(x || "").replace(BEH_BOX_RE, " ");
    if (!t.trim()) return;
    if (SIB_EN.test(t)) ownSelf = true;
    if (/[A-Za-z]{3,}/.test(t)) { ownSelf = true; otherAggr = true; } // 영어로 적은 설명은 나누지 않는다
    if (/(자기|자신|스스로|본인|자해|자학|헤드\s*뱅|쿵쿵)/.test(t)) ownSelf = true;
    if (new RegExp("(^|[^가-힣])지\\s+" + BODY).test(t)) ownSelf = true; // '지 머리를'(= 자기)
    if (new RegExp("(^|[^가-힣])" + BODY + "(때리|치기|박기|깨물|긁|할퀴|뜯|꼬집)").test(t)) ownSelf = true; // 띄어쓰기 없이 '얼굴때리기'
 // 공격 체크라도 자기 몸 이야기가 보이면 둘 다
    if (OTHER_BODY_RE().test(t)) otherAggr = true; // 엄마 얼굴을, 친구 손을 …
    t.replace(OTHER_OBJ(), (m, w) => {
      if (!new RegExp("^(" + BODY.slice(1, -1) + "|종아리|정강이|뒤통수|턱|발목|딱지|상처|자기|자신|스스로|본인|자기\\s*자신)$").test(w)) otherAggr = true;
      return m;
    });
    // 자해 체크인데 사람(엄마·친구·타인 등)과 다치게 하는 말이 함께 보이면 둘 다로 둔다
    if (selfBox && new RegExp(PERSON).test(t) && new RegExp(HURT_V).test(t)) otherAggr = true;
    [...SIB_SPANS, SIB_SELF_WORD, SIB_GENERIC()].forEach((re, i) => { t = t.replace(re, (m, ...r) => {
      const str = r[r.length - 1], at = r[r.length - 2] + (m.match(/^[^가-힣]/) ? 1 : 0);
      const sent = str.slice(0, at).split(/[.!?\n]/).pop();
      const prev = (sent.trim().split(/\s+/).pop() || "").replace(/[^가-힣A-Za-z0-9]/g, "");
      const strictSelf = i === 0 || selfSpanOk(str, at) && !OTHERS_BODY.test(str.slice(0, at));
      if (!strictSelf) otherAggr = true; // 남의 몸일 수 있음
      // 바로 앞 낱말이 사람 이름·호칭이 아니면 자기 몸일 수도 있음
      if (strictSelf || !(PERSON_END.test(prev) || /(의|님)$/.test(prev))) ownSelf = true;
      return " ";
    }); });
    AGGR_SPANS.forEach((re) => { if (re.test(t)) otherAggr = true; re.lastIndex = 0; });
  });
  if (selfBox) return otherAggr ? both : { sib: true, aggr: false };
  if (!aggrBox) { // 체크가 없을 때: 자기 몸이 분명하거나 남·물건이 분명할 때만 나눈다 ('팔 깨물기'처럼 누구 몸인지 모르면 둘 다)
    const clearSelf = /(자기|자신|스스로|본인|자해|헤드\s*뱅)|(^|[^가-힣])지\s+(머리|얼굴|뺨|손|팔)|(머리|이마)[^.,]{0,6}(박|부딪|찧|쿵)|(손등|손가락|입술|팔뚝)[^.,]{0,6}(깨물|깨뭄|깨묾|물어|뜯|긁)/.test(all);
    if (otherAggr && !ownSelf) return { sib: false, aggr: true };
    if (ownSelf && !otherAggr && clearSelf) return { sib: true, aggr: false };
    return both;
  }
  return ownSelf ? both : { sib: false, aggr: true };
}
// 물건을 빼앗거나 가져가는 행동이 있을 때만 '가져간 물건 돌려받기' 문장을 넣는다 (원장 승인 2026-12-06)
// 옷 벗기, 자리 이탈(교실 밖이 아닌 자리 뜨기), 소리가 나는 행동 (원장 승인 2026-12-07)
const UNDRESS_RE = /(옷\s*(을\s*)?(다\s*)?벗|탈의|바지\s*(를\s*)?내(리|림|려|린)|팬티\s*(를\s*)?(벗|내)|기저귀\s*(를\s*)?(빼|벗))/; // 흐트러진 표현 보강 (2026-12-09)
const SEAT_RE = /(자리\s*이탈|자리\s*(를\s*)?(뜨|떠|벗어나|벗어남|비우)|자리에서\s*(일어나|벗어나|벗어남)|돌아다(니|님|녀)|착석\s*거부|못\s*앉아)/;
const SOUND_RE = /(소리|두드|박수|흥얼|혼잣말|노래|발\s*구르|책상\s*치|문\s*(을\s*)?(쾅|세게)|박기|박음|부딪|소음|괴성|비명|쳐다|흔들|빛|돌리|회전|문지르|비비|긁|만지)/; // 소리·보이는 자극·만지는 자극 (그 밖이면 예시를 뺀다)
// 빼앗은 것이 음식이면 돌려받기 대신 '입에 넣은 건 두고 남은 것만 치우기' (원장 결정 2026-12-07)
const FOOD_RE = /(간식(?!\s*시간)|음식|과자|사탕|젤리|빵|우유|주스|음료|밥(?!\s*(시간|그릇|먹을\s*때))|반찬|먹을\s*것|(뺏|빼앗|훔쳐)[어아]?\s*마(시|심|셔)|(뺏|빼앗|가로채|낚아채|집)[어아]?\s*먹|(가져|집어\s*)가서?\s*먹)/;
const GRAB_RE = /(빼앗|뺏|가져가|가져감|가로채|낚아채|훔치|훔쳐|훔침|집어 ?가|집어\s*먹)/;
const ELOPE_RE = /(뛰쳐|뛰어나|도망|도주|가출|탈출|무단 ?이탈|밖으로 (뛰|나가|나감|달려)|밖(에)? ?(뛰어|나감|나가버|달려)|교실(을|에서)? ?(밖으로 |밖 )?(나감|나가|이탈)|복도로 (나감|나가|뛰)|문\s*(을\s*)?열고\s*(나가|나감)|현관(으로|을|에서)?\s*(뛰|나가|나감|달려)|(찻길|도로|차도)(로|에)\s*(뛰|나가|나감|달려)|수업\s*중\s*(에\s*)?나(가|감))/;
function generateBIP(func, childName, targetBeh, setting, secondaryFuncs = [], flags = {}) {
  const libs = setting === "pbs" ? INTERVENTION_LIB_SCHOOL : INTERVENTION_LIB;
  const lib = libs[func];
  if (!lib) return null;
  const name = displayName(childName, !!flags.teen);
  // 목표행동은 따옴표로 묶어 "'물건 던지기' 행동"처럼 넣는다 (입력 문구가 무엇이든 문장이 깨지지 않게)
  const rawBeh = (targetBeh || "").trim().replace(/['"‘’“”]/g, "");
  const beh = rawBeh ? (rawBeh.length > 14 ? "표적행동" : /행동$/.test(rawBeh) ? `'${rawBeh}'` : `'${rawBeh}' 행동`) : "도전적 행동"; // 긴 표적행동은 따옴표로 되풀이하지 않음 (2026-12-09) // '자해 행동' 행동이 되지 않게 (2026-12-08)
  // 1차가 신체·통증이면 의학적 원인 확인 뒤 재평가하므로 2차 중재를 넣지 않는다
  const secs = func === "physical" ? [] : (secondaryFuncs || []).filter((f) => f !== func && libs[f]);
  const secAnt = [], secRep = [], secCon = [], secAntTop = [], secConTop = [];
  const isSchool = setting === "pbs";
  // 빼앗기: 음식(알레르기·119)과 물건 돌려받기 문장 — 선호물+관심 조합, 그리고 선호물 기능만 있을 때도 (2026-12-09 검토)
  const grabPush = (ok) => {
    if (flags.grab && flags.food && ok)
      secCon.push("음식 알레르기는 보호자와 미리 확인해 두고, 빼앗아 먹은 뒤 두드러기·입술 붓기·기침·숨쉬기 힘듦이 보이면 바로 119에 연락한다. 도전적 행동으로 가져간 음식 가운데 이미 입에 넣은 것은 억지로 빼지 않고, 남은 것은 말·눈맞춤 없이 치우고 빼앗긴 사람에게는 따로 챙겨 주며, 그 뒤 바르게 요청하면 간식 시간이고 하던 과제가 없을 때는 바로 주고, 그렇지 않으면 언제 먹을 수 있는지 알려 준다."
        + ([func, ...secs].includes("escape") ? " 과제는 거두지 않고 그대로 이어 가게 한다." : ""));
    // 간식과 장난감을 함께 빼앗는 아이는 물건 문장도 넣는다 (2026-12-09 검토)
    if (flags.grab && (!flags.food || flags.objToo) && ok)
      secCon.push("도전적 행동으로 가져간 물건은 원래 가진 사람에게 담담하게 돌려주게 하며, 그 과정에서 눈맞춤·말을 최소화한다." + " 돌려주지 않으려 하면 억지로 빼앗지 않고 말·눈맞춤 없이 기다리며, 그동안 다른 선호물·활동은 주지 않고"
        // 2026-12-02 최종 검토: 회피 기능도 있으면 기다림이 과제 회피가 되지 않게, 학교는 또래 물건이면 또래를 먼저 챙김
        + ([func, ...secs].includes("escape") ? ", 과제는 거두지 않고 그대로 남겨 두었다가 물건을 내려놓으면 바로 이어 가게 하고, 정해 둔 시간이 지나도 내려놓지 않으면 물건을 든 채로라도 과제를 최소 분량 마치게 한 뒤 물건을 돌려받으며" : "")
        + (isSchool ? ", 또래의 물건이면 또래에게 같은 물건이나 대신 쓸 물건을 먼저 챙겨 주고" : "")
        + ", 안전이 위협될 때만 " + (isSchool ? "지원 인력을" : "다른 치료사를") + " 부른다.");
  };
  secs.forEach((f) => {
    const tag = `[2차·${UNIFIED_FUNC_NAME[f].split(" (")[0]}] `;
    const L = libs[f];
    // 선행: 앞 3개
    L.antecedent.slice(0, 3).forEach((t) => (f === "physical" ? secAntTop : secAnt).push(tag + t)); // 2차 신체는 2번 맨 위로 (원장 승인 2026-12-01)
    // 대체: 가르치는 항목 + '요청하면 들어준다' 항목이 함께 들어가게 고른다
    let rep;
    if (f === "escape") rep = [...(isSchool ? L.replacement.slice(0, 2) : [L.replacement[0], L.replacement[1], L.replacement[2]]), L.replacement.find((t) => /지연 감내/.test(t))]; // 도움 요청도 함께 (원장 승인 2026-12-01), 지연 감내도 (2026-12-07)
    else if (f === "tangible") rep = [L.replacement[0], (isSchool
      ? "적절한 요청·기다림에는 약속대로 선호물·차례를 제공한다. 처음에는 요청할 때마다 제공하고, 요청이 자리 잡으면 기다리기를 점차 섞는다."
      : "적절한 요청에는 즉시 선호물을 제공하고, 요청이 자리 잡으면 '지금은 안 되지만 이따가'와 기다리기를 점차 섞는다.")
      + (func === "escape" || secs.includes("escape") ? " 다만 과제 중 요청에는 '먼저 할 일, 그다음 원하는 것'으로 안내하고 정해진 분량을 마친 뒤 제공한다." : "")];
    else if (f === "physical" && (func === "escape" || secs.includes("escape"))) rep = [L.replacement[0].replace("'아파요'·'도와주세요' 말하기·카드", "'아파요' 말하기·카드"), L.replacement[1]]; // '도와주세요'는 과제 도움 카드와 겹치므로 뺌
    else if (f === "sensory" && (func === "escape" || secs.includes("escape")))
      rep = [L.replacement[0], L.replacement[1] + " 다만 과제 중에 요청하면 손에 쥐고 쓸 수 있는 도구를 주거나, 정해진 분량을 마친 뒤 제공한다."]; // 2차 회피 원칙 확대 (2026-12-01)
    else if (f === "attention" && isSchool) rep = L.replacement.slice(0, 2).map((t) => /또래 짝\(버디\)/.test(t) ? t + " 버디는 함께 활동하는 역할만 맡고 행동을 제지하지 않게 하며, 행동이 나오면 버디가 정해 둔 자리로 옮겨 가게 한다." : t); // 1차 관심에는 4번에 같은 단서가 있음 (원장 승인 2026-12-01)
    else rep = L.replacement.slice(0, 2);
    rep.filter(Boolean).forEach((t) => secRep.push(tag + t));
    // 후속: 1차 것만 쓰되, 두 기능이 부딪히는 경우에만 한 줄 덧붙인다
    if (f === "physical") {
      // 그 계획에 실제로 있는 소거 항목만 적고, 선호물 문장은 선호물 기능이 있을 때만 넣는다 (K3 원장 승인 2026-12-01)
      const others = [func, ...secs.filter((x) => x !== "physical")];
      const NM = isSchool ? { escape: "과제 지속", attention: "무관심" } : { escape: "과제 지속", attention: "무관심", sensory: "감각 소거" }; // ※ 문장과 같은 이름 (2026-12-01)
      // 2차로 붙은 기능은 4번에 실제 소거 줄이 들어가는 것만 (※ 자해 문장과 같은 기준: 2차 관심은 1차가 회피가 아닐 때만, 2차 감각은 없음)
      const extIn = (x) => x === func || x === "escape" || (x === "attention" && func !== "escape");
      const names = [...new Set(others.filter(extIn).map((x) => NM[x]).filter(Boolean))];
      const hasTan = others.includes("tangible");
      // 이유 괄호는 '적용하지 않는다' 바로 뒤에, 선호물 문장은 따로 (원장 승인 2026-12-01)
      const sibEsc = flags.harmful && flags.sib !== false && others.includes("escape"); // 자해 + 회피 + 통증 (원장 결정 2026-12-08)
      secConTop.push(tag + (sibEsc
        ? "자해가 있고 통증이 의심되므로, 진료로 통증 여부를 확인하기 전까지는 행동 직후 몸 상태를 먼저 살펴 통증 징후(특정 부위를 만지거나 누르기, 그 부위를 못 만지게 하기, 평소와 다른 울음·표정, 먹거나 자는 모습의 변화 등)가 있으면 과제를 중단하고, 징후가 없으면 미리 정한 최소 분량까지만 이어 가며, " + (names.length ? "그보다 더 이어 가게 하는 이 칸의 " + names.join("·") + " 항목은 의학적 확인을 마친 뒤에 " + (isSchool ? "PBS 자문위원과 함께 " : "") + "적용 여부를 정한다." : "과제 지속은 의학적 확인 뒤 적용 여부를 정한다.")
        : "통증·신체 불편이 의심되는 동안에는 " + (names.length ? "이 칸의 " + names.join("·") + " 항목을 적용하지 않고 " : "") + "몸 상태를 살피며 안전 확보와 원인 확인을 우선한다"
        + (isSchool || !names.length ? "." : " (실제 통증을 방치할 위험)."))
        + (hasTan ? " 선호물은 행동 직후에 주지 않고, 진정된 뒤에도 요청·차례 같은 정해진 방식을 거쳐서만 얻게 한다." : ""));
    }
    if (f === "escape" && func === "attention") secCon.push(tag + "과제 중 도전적 행동에는 반응을 최소화하되 과제 요구는 거두지 않고 계속하게 하여, 무관심이 과제 회피로 이어지지 않게 한다.");
    if (f === "attention" && func === "escape") secCon.push(tag + "과제를 이어 가게 할 때는 말·눈맞춤을 최소화하고 촉구를 짧고 중립적으로 하여, 과제 지속 과정이 관심 강화가 되지 않게 한다.");
    // 그 밖의 2차 기능은 그 기능의 첫 후속결과 문장(소거·강화)을 붙인다
    const comboCon = f === "physical" || (f === "escape" && func === "attention") || (f === "attention" && func === "escape");
    if (!comboCon && L.consequence[0]) secCon.push(tag + L.consequence[0]);
    // 획득과 관심이 함께일 때: 무관심하는 동안 가져간 물건을 그대로 갖게 되지 않게 잇는 문장 (원장 승인 2026-11-15, 소거 줄 뒤로 2026-12-01)
    grabPush((func === "tangible" && f === "attention") || (func === "attention" && f === "tangible"));
  });
  grabPush(func === "tangible" && !secs.includes("attention"));
  // 뛰쳐나가는 아이: 무관심 줄을 '데려오는 동안에도 같은 방식'으로 잇는다 (2026-12-08)
  function elopeAttn(t) {
    // 뛰쳐나가는 아이에게는 무관심 줄을 따로 두지 않는다: 4번 첫 줄의 '말·표정을 줄인 채 데려오기'로 대신함 (원장 결정 2026-12-09)
    if (/^도전적 행동에는 계획된 무관심\(소거\)을 적용한다 —/.test(t)) return "도전적 행동에는 계획된 무관심(소거)을 적용해 눈맞춤·말·표정 반응을 최소화하되, 뛰쳐나가기는 무관심으로 두지 않고 위 항목대로 따라가 데려온다.";
    return t.replace("도전적 행동에는 계획된 무관심(소거)을 적용한다 — 눈맞춤·말·표정 반응을 최소화한다.", "도전적 행동에는 계획된 무관심(소거)을 적용해 눈맞춤·말·표정 반응을 최소화한다.")
      .replace("도전적 행동에는 계획된 무관심으로 대응하며,", "도전적 행동에는 계획된 무관심으로 대응하며,");
  }
  const pre = [], post = [];
  // 표적행동이 자해·공격이면 소거·무관심 항목 앞에 확정 문장을 둔다
  // ※ 문장 속 '소거 관련 항목'은 1차 기능에 맞는 말만 쓴다
  const EXT = { attention: "무관심", escape: "과제 지속", tangible: "선호물 미제공", sensory: "감각 소거" };
  // 2차 기능 후속 줄에 소거가 들어가는 경우(회피·선호물, 그리고 1차가 회피가 아닐 때의 관심)도 ※ 문장에 함께 적는다 (원장 승인 2026-12-01)
  const secExt = secs.filter((f) => f === "escape" || f === "tangible" || (f === "attention" && func !== "escape")).map((f) => EXT[f]);
  const extName = [...new Set([EXT[func] || "소거", ...secExt])].join("·");
  const harmKind = flags.sib === false ? (flags.throwObj || flags.tear ? "공격·물건 파괴" : "공격") : flags.aggr === false ? "자해" : "자해·공격"; // 표적행동 종류에 맞게 (2026-12-08)
  const peerP = ""; // 또래 보호는 5번 위기·안전 칸에만 (나4 겹침 줄임, 2026-12-09)
  if (flags.harmful && func !== "physical") pre.push(isSchool && func === "sensory"
    // 학교 감각 1차에는 감각 소거 항목이 없으므로 따로 쓴다 (A6 원장 승인 2026-12-01). 2차 소거가 있으면 그 이름을 덧붙인다
    ? "※ 이 학생의 표적행동은 " + harmKind + "에 해당하므로, 행동이 나오는 동안에는 먼저 안전을 확보하" + (peerP ? peerP + "하" : "") + "며, 계획적으로 감각 자극을 차단하거나 신체로 개입하는 절차는 PBS 자문위원과 정한 범위에서만 한다. 다칠 위험이 큰 순간의 짧은 보호는 5번 위기 절차를 따른다."
      + (secExt.length ? " 이 칸의 " + [...new Set(secExt)].join("·") + " 항목도 PBS 자문위원과 함께 적용 여부·신체 개입 범위를 정한 뒤 적용한다." : "")
    : isSchool
    ? "※ 이 학생의 표적행동은 " + harmKind + "에 해당하므로, 이 칸의 " + extName + " 항목은 PBS 자문위원과 함께 적용 여부·신체 개입 범위를 정한 뒤 적용하고, 행동이 나오는 동안에는 먼저 안전을 확보" + (peerP ? "하" + peerP : "") + "한다. 다칠 위험이 큰 순간의 짧은 보호는 5번 위기 절차를 따른다."
    : "※ 이 아동의 표적행동은 " + harmKind + "에 해당하므로, 이 칸의 " + extName + " 항목은 적용 여부·신체 개입 범위를 먼저 정한 뒤 적용하고, 행동이 나오는 동안에는 먼저 안전을 확보한다.");
  // 2026-12-02 검토: '정한 뒤 적용'이 그 전에는 선호물을 줘도 된다고 읽히지 않게
  // 2026-12-06 원장 승인: 회피·관심·선호물에도 정하기 전 기본값을 넣는다 (관심은 2차여도 넣음 — 부모님용과 같게, 2026-12-07)
  const painHere = flags.painCheck || secs.includes("physical");
  if (pre.length) {
    const all = [func, ...secs];
    const before = [
      !painHere && all.includes("escape") && "과제를 없애거나 줄이지 않",
      !painHere && all.includes("attention") && "길게 반응하지 않",
      (!flags.painCheck || !painHere) && all.includes("tangible") && "선호물을 주지 않", // 통증이 의심돼도 선호물은 행동 직후에 주지 않음 (원장 결정 2026-12-09)
    ].filter(Boolean);
    if (before.length) pre[pre.length - 1] = pre[pre.length - 1].replace(/항목은 (PBS 자문위원과 함께 )?적용 여부·신체 개입 범위를 (먼저 )?정한 뒤 적용하고/, (m, a) => "항목을 어떤 방식·신체 개입 범위로 적용할지는 " + (a ? "PBS 자문위원과 함께 " : "") + "먼저 정하고") + " 정하기 전에도 행동 직후에 " + before.map((t, i) => t + (i < before.length - 1 ? "고" : "는다")).join(", ") + ".";
  }
  // 센터: 누가 정하는지와 보호자 동의를 적는다 (원장 결정 2026-12-09 — 원장 이름 대신 '담당 BCBA')
  if (!isSchool) for (let i = 0; i < pre.length; i++) pre[i] = pre[i]
    .replace("항목은 적용 여부·신체 개입 범위를 먼저 정한 뒤 적용하고", "항목은 담당 BCBA가 보호자 동의를 받아 적용 여부·신체 개입 범위를 먼저 정한 뒤(이 계획서에 적음) 적용하고")
    .replace("항목을 어떤 방식·신체 개입 범위로 적용할지는 먼저 정하고", "항목을 어떤 방식·신체 개입 범위로 적용할지는 담당 BCBA가 보호자 동의를 받아 먼저 정하고(이 계획서에 적음)");
  // 통증 점수도 1차와 비슷하면(2차로 고르지 않았어도) 몸 상태 확인을 넣는다 — 소거 항목보다 먼저 읽히게 맨 위로 (원장 승인 2026-12-01)
  const painTop = [];
  if (flags.painCheck && func !== "physical" && !secs.includes("physical")) painTop.push(
    "※ 기능평가에서 통증·신체 불편 점수도 1차 기능과 비슷하게 높게 나왔으므로, 행동이 늘면 먼저 몸 상태(피곤·통증·가려움 등)를 " + (isSchool ? "보건교사와 함께 " : "") + (() => {
      // 4번에 실제로 있는 소거 항목 이름만 적고, 선호물 기능이 있으면 '진정 뒤 정해진 방식으로' (원장 승인 2026-12-01)
      const NM = isSchool ? { escape: "과제 지속", attention: "무관심" } : { escape: "과제 지속", attention: "무관심", sensory: "감각 소거" }; // 자해·공격 ※와 같은 이름
      const extIn = (x) => x === func || x === "escape" || (x === "attention" && func !== "escape");
      const nm = [...new Set([func, ...secs].filter(extIn).map((x) => NM[x]).filter(Boolean))].join("·");
      const tan = [func, ...secs].includes("tangible") ? " 통증 여부와 관계없이 선호물은 행동 직후에 주지 않으며, 진정된 뒤에도 요청·차례 같은 정해진 방식을 거쳐서만 얻게 한다." : "";
      if (flags.harmful && flags.sib !== false && [func, ...secs].includes("escape")) return "확인하며, 자해가 있으므로 진료로 통증 여부를 확인하기 전까지는 행동 직후 몸 상태를 먼저 살펴 통증 징후(특정 부위를 만지거나 누르기, 그 부위를 못 만지게 하기, 평소와 다른 울음·표정, 먹거나 자는 모습의 변화 등)가 있으면 과제를 중단하고 징후가 없으면 미리 정한 최소 분량까지만 이어 가며, " + (nm ? "그보다 더 이어 가게 하는 이 칸의 " + nm + " 항목은 의학적 확인을 마친 뒤에 " + (isSchool ? "PBS 자문위원과 함께 " : "") + "적용 여부를 정한다." : "보호자에게 의료 확인을 권한다.") + tan; // 원장 결정 2026-12-08
      return "확인하며, 통증이 의심되는 날에는 " + (nm ? "이 칸의 " + nm + " 항목을 적용하지 않고 " : "몸 상태 확인을 우선하고 ") + "보호자에게 의료 확인을 권한다." + tan;
    })());
  // 2차가 회피일 때: 1차 선호물·감각의 '요청하면 준다'가 과제에서 빠져나가는 통로가 되지 않게 (원장 승인 2026-12-01)
  const escTask = secs.includes("escape");
  const ownCon = lib.consequence.map((t) => flags.harmful ? t : t.replace("에서 하며, 자해 행동에는 적용 여부를 먼저 정한 뒤 적용한다.", "에서 한다.")) // 자해가 아니면 이 단서는 빼기 (원장 승인 2026-12-08)
    .map((t) => flags.elope || flags.noSoundEx ? t.replace("예: 그 행동으로 생기는 소리·촉감·보이는 자극이 덜 생기도록 환경을 조정한다 — ", "") : t).map((t, i) => escTask && func === "tangible" && i === 1
    ? t + " 다만 과제 중 요청에는 '먼저 할 일, 그다음 원하는 것'으로 안내하고 정해진 분량을 마친 뒤 제공한다."
    // 센터 관심 + 공격: 또래가 맞지 않게 (원장 승인 2026-12-06)
    : flags.elope ? elopeAttn(t)
    : false && /^짝수업·그룹 수업에서는 또래가/.test(t) ? t + " 밀리거나 맞을 위험이 있으면 또래를 먼저 다른 자리로 옮긴다." : t).filter((t) => t !== "");
  // 뛰쳐나가기: 데려온 뒤 대응 (부모님용과 맞춤, 원장 승인 2026-12-06)
  if (false) post.push("짝수업·그룹 수업에서 밀리거나 맞을 위험이 있으면 또래를 먼저 다른 자리로 옮긴다.");
  // 옷 벗기·자리 이탈: 그 자리에서 할 일 (원장 승인 2026-12-07)
  const painNow = func === "physical" || secs.includes("physical") || flags.painCheck;
  if (flags.undress) post.push((isSchool ? "옷을 벗으면 먼저 다른 학생의 시선을 가리고(가림막·자리 이동), " : "옷을 벗으면 ")
    + "말·표정을 줄인 채 담담하게 다시 입게 하며" + (isSchool ? "(어려우면 같은 성별 교직원이 다른 교직원이 함께 있는 자리에서 도와 입힌다), " : "(어려우면 다른 아동이 보지 않는 곳에서, 다른 치료사가 함께 있는 자리에서 도와 입힌다), ") + (painNow ? "통증이 의심되지 않으면 " : "") + "하던 활동으로 돌아가게 한다.");
  if (flags.seat) post.push("자리를 뜨면 말·표정을 줄인 채 짧게 자리로 안내하고, " + (painNow ? "통증이 의심되지 않으면 " : "") + "하던 활동을 이어 가게 한다.");
  const elopeTop = [];
  const noBuddy = isSchool && flags.harmful && flags.aggr !== false; // 공격 학생에게는 또래 짝을 붙이지 않음 (원장 결정 2026-12-09)
  if (func === "attention" && (flags.painCheck || secs.includes("physical"))) post.push("아파하는 모습을 보이거나 '아파요'를 알리면 짧게 살피고, 아픈 곳이 없으면 길게 이어 가지 않고 하던 활동으로 돌아간다."); // 관심 기능: 아픔 표현이 관심 통로가 되지 않게 (원장 결정 2026-12-09)
  if (flags.shout) post.push((flags.painCheck || secs.includes("physical") ? "(통증이 의심되지 않는 날) " : "") + (func === "attention" ? "소리를 지르면 맞대응하거나 설득하지 않고 말 없이 잦아들 때까지 기다리며" : "소리를 지르면 같은 크기로 맞대응하거나 길게 설득하지 않고, 낮고 짧은 목소리로 한 번만 안내한 뒤 잦아들 때까지 기다리며")
    + ([func, ...secs].includes("tangible") && [func, ...secs].includes("escape") ? ", 소리를 질렀다고 걷은 물건을 돌려주거나 요구를 거두지 않는다."
      : [func, ...secs].includes("tangible") ? ", 소리를 질렀다고 걷은 물건을 돌려주거나 원하는 것을 주지 않는다."
      : [func, ...secs].includes("escape") ? ", 소리를 질렀다고 요구를 거두지 않는다." : ", 소리를 질렀다고 관심을 더 주지 않는다."));
  if (flags.tear && [func, ...secs].includes("escape")) post.push(flags.harmful || flags.painCheck || secs.includes("physical") ? "학습지를 찢으면 꾸짖거나 길게 말하지 않으며, 같은 분량을 새로 줄지는 위 " + [flags.harmful && "※", (flags.painCheck || secs.includes("physical")) && "통증 확인 기준"].filter(Boolean).join("와 ") + ((flags.painCheck || secs.includes("physical")) ? "을" : "를") + " 따른다." : "학습지를 찢으면 꾸짖거나 길게 말하지 않고 같은 분량을 새로 제시한다."); // 나5 (2026-12-09)
  // 중·고등학생 선호물: 휴대폰 걷는 방법을 넣고 '빌려줘·차례 지키기'는 뺀다 (원장 결정 2026-12-09)
  const teenTan = !!flags.teen && [func, ...secs].includes("tangible");
  const teenTanStrip = (t) => !teenTan ? t : t.replace("원하는 것이 다른 아동이 쓰고 있는 물건이면 그 아동에게 '빌려줘'라고 요청하고 차례를 기다리게 하며, 사용 시간이 정해진", "사용 시간이 정해진")
    .replace("다른 학생이 쓰고 있는 물건이면 '빌려줘'라고 요청하고 차례를 기다리게 하며, 사용 시간이 정해진", "사용 시간이 정해진")
    .replace("요청하거나 차례를 기다릴 기회", "요청하거나 정한 시각까지 기다릴 기회").replace("얻지 못하거나 순서를 기다려야 할 때", "얻지 못하거나 사용을 멈춰야 할 때(예: 휴대폰을 걷을 때)").replace("약속대로 선호물·차례를 제공한다", "약속대로 선호물을 제공한다");
  // 드러눕는 아이: 기다렸다 다시 제시, 일으키는 신체 촉구는 먼저 정함 (원장 결정 2026-12-09)
  if (flags.dropDown && [func, ...secs].includes("escape")) post.push((flags.painCheck || secs.includes("physical") ? "(통증이 의심되지 않는 날) " : "") + (func === "attention" ? "바닥에 드러누우면 과제를 치우지 않고 말·눈맞춤 없이 기다리다가 울음이 잦아들면 다시 제시하며, 드러누운 " + (isSchool ? "학생" : "아동") + "을 일으키는 신체 촉구도 " + (isSchool ? "PBS 자문위원과 " : "담당 BCBA가 보호자 동의를 받아 ") + "미리 정한 범위에서만 한다." : (isSchool ? "바닥에 드러누우면 과제를 치우지 않고 곁에서 기다리다가 울음이 잦아들면 학생 앞에 다시 제시하며, 드러누운 학생을 일으키는 신체 촉구도 PBS 자문위원과 미리 정한 범위에서만 한다."
    : "바닥에 드러누우면 과제를 치우지 않고 곁에서 기다리다가 울음이 잦아들면 아동 앞에 다시 제시하며, 드러누운 아동을 일으키는 신체 촉구도 담당 BCBA가 보호자 동의를 받아 미리 정한 범위에서만 한다.")));
  if (flags.elope) elopeTop.push((isSchool ? "뛰쳐나가면 미리 정한 지원 인력이 시야에서 놓치지 않게 바로 따라가 데려오고(담임은 학급에 남음)," : "뛰쳐나가면 시야에서 놓치지 않게 바로 따라가 데려오되,") + " 계단·출입문·차도로 향하면 먼저 불러 멈추게 하고, 멈추지 않으면 " + (flags.teen ? "앞질러 막아" : "앞질러 막거나 손을 잡아") + " 세운다(위험한 순간의 즉시 안전 조치로만 쓴다). " + (func === "physical"
    ? "데려온 뒤에는 따라가는 과정이 놀이나 관심이 되지 않게 담담하게 대하고, 먼저 통증·신체 불편 여부를 확인한다."
    : (secs.includes("physical") || flags.painCheck ? "데려온 뒤에는 먼저 몸 상태를 살피고, 통증이 의심되지 않으면 " : "데려온 뒤에는 ")
      + "따라가는 과정이 놀이나 관심이 되지 않게 말·표정을 줄인 채 담담하게 "
      + (flags.harmful && [func, ...secs].includes("escape") ? "대하고(하던 과제로 돌아가는 방식은 위 ※대로 정한다)" : [func, ...secs].includes("escape") ? "하던 과제로 돌아가 미리 정해 둔 최소 분량이라도 이어 가게 하며" : "하던 활동으로 돌아가게 하며")
      + ", 밖에서 손에 넣은 물건이 있으면 돌려받는다."));
  // 입으로 하는 행동이면 구강 예시만, 아니면 씹기 도구 예시를 뺀다 (2026-12-09)
  const vocalFit = (t) => !flags.vocal ? t : t.replace("전정 자극이면 짐볼·흔들의자를", "전정 자극이면 짐볼·흔들의자, 청각 자극이면 헤드폰으로 듣는 좋아하는 소리를").replace("(예: 피젯토이, 무릎담요 —", "(예: 헤드폰으로 듣는 좋아하는 소리, 피젯토이 —").replace("(예: 필기구형 피젯 도구, 스트레스볼 —", "(예: 이어폰으로 듣는 좋아하는 소리, 필기구형 피젯 도구 —");
  const oralFit = (t) => flags.oral === undefined ? vocalFit(t) : vocalFit(flags.oral
    ? t.replace(/예: 촉각 자극이면 촉감 놀잇감, 구강 자극이면 씹기 목걸이, 전정 자극이면 짐볼·흔들의자를 손 닿는 곳에 둔다\./, "예: 씹기 목걸이처럼 입으로 쓰는 도구를 손 닿는 곳에 둔다.")
    .replace("(보기·듣기·만지기·입으로 느끼기·움직이기 등)", "(입으로 깨무는 감각)")
    : t.replace(/, 구강 자극이면 씹기 목걸이/, "").replace(/, 씹기 목걸이 —/, " —").replace(/, 눈에 덜 띄는 씹기 도구 —/, " —"));
  if (flags.harmful) for (let i = 0; i < ownCon.length; i++) ownCon[i] = ownCon[i].replace("줄지 않고 감각 소거도 쓸 수 있는 범위가 좁으므로,", "줄지 않으므로,"); // 감각 소거 말 되풀이 줄임 (2026-12-09)
  const fitEx = (t) => (flags.elope || flags.seat ? t.replace("'조용히 앉아서 기다렸구나!'", "'끝까지 자리에 있었구나!'") : t)
    .replace("(예: 휴대폰·태블릿)", flags.teen ? (isFoodOnly(flags) ? "" : "(예: 휴대폰)") : "(예: 태블릿·영상)").replace("(예: 태블릿·영상)", flags.teen ? "(예: 휴대폰)" : "(예: 태블릿·영상)").replace("사용 시간이 정해진 물건(예: 휴대폰)은 정한 시간 안에서만 바로 제공하고 그 밖에는 언제 쓸 수 있는지", isFoodOnly(flags) ? "간식은 정한 시간 안에서만 바로 제공하고 그 밖에는 언제 먹을 수 있는지" : "사용 시간이 정해진 물건(예: 휴대폰)은 정한 시간 안에서만 바로 제공하고 그 밖에는 언제 쓸 수 있는지");
  const foodFit = (t) => isFoodOnly(flags) ? t.replace(/사용 시간이 정해진 물건(\(예: [^)]*\))?은 정한 시간 안에서만 (바로 )?제공하고 그 밖에는 언제 쓸 수 있는지/, "간식은 정한 시간 안에서만 $2제공하고 그 밖에는 언제 먹을 수 있는지") : t; // 간식만 빼앗는 아이 (2026-12-09)
  const ownRep = lib.replacement.map((t, i) => escTask && func === "sensory" && i === 1
    ? t + " 다만 과제 중에 요청하면 손에 쥐고 쓸 수 있는 도구를 주거나, 정해진 분량을 마친 뒤 제공한다." : t);
  return {
    func,
    funcName: UNIFIED_FUNC_NAME[func],
    setting: setting === "pbs" ? "school" : "center",
    hypothesis: teenTanStrip(lib.hypothesis(name, beh, flags)),
    antecedent: [...(teenTan && !isFoodOnly(flags) ? [isSchool
      ? "휴대폰처럼 사용 시간이 정해진 물건은 걷기 전에 예고하고 돌려받는 시각을 미리 보여 준 뒤, 학생이 직접 보관함에 넣게 하며 교사가 손에서 빼앗지 않는다."
      : "휴대폰처럼 사용 시간이 정해진 물건은 사용 시간이 끝나기 전에 예고하고 다시 쓸 수 있는 시각을 미리 보여 준 뒤, 아동이 직접 정해진 곳에 두게 하며 치료사가 손에서 빼앗지 않는다."] : []),
      ...[...secAntTop, ...lib.antecedent, ...secAnt].filter((t) => !(teenTan && /순서표·차례 표시|공유 자원은 순서표|'누구 차례일까|^전이\(활동 종료\) 전에 예고하고/.test(t)))].map(teenTanStrip).map(flags.teen ? (t) => teenize(t, flags) : (x) => x).map(oralFit).map(fitEx).map(foodFit).map((t) => commFit(t, flags)),
    replacement: [...ownRep, ...secRep].filter((t) => !(isSchool && flags.harmful && flags.aggr !== false && /또래 짝\(버디\)/.test(t))).map(teenTanStrip).map(flags.teen ? (t) => teenize(t, flags) : (x) => x).map(oralFit).map(fitEx).map(foodFit).map((t) => commFit(t, flags)),
    // 자해·공격 ※ 문장이 맨 위에 들어가면, 아래 항목 속 같은 뜻의 단서는 빼서 되풀이를 막는다
    consequence: [...pre, ...painTop, ...secConTop, ...elopeTop, ...(pre.length || !flags.harmful ? ownCon.map(stripHarmClause) : ownCon), ...(pre.length || !flags.harmful || ownCon.some((t) => /자해·공격/.test(t)) ? secCon.map(stripHarmClause) : secCon.map((t, i) => secCon.slice(0, i).some((x) => /자해·공격/.test(x)) ? stripHarmClause(t) : t)).map((t) => flags.elope ? elopeAttn(t) : t), ...post].map(teenTanStrip).filter((t) => !(teenTan && /^차례를 잘 지키거나 기다린 것을/.test(t))).map(flags.teen ? (t) => teenize(t, flags) : (x) => x).map(fitEx).map(foodFit).map((t) => commFit(t, flags)).map((t) => noBuddy ? t.replace(" 버디는 함께 활동하는 역할만 맡고 행동을 제지하지 않게 한다.", "") : t).filter((t) => t !== ""),
    secondaryFuncs: secs,
    flags: { noExt: func === "physical", painFirst: !!(flags.painCheck || secs.includes("physical")), attn: func === "attention" || secs.includes("attention"), esc: func === "escape" || secs.includes("escape"), sens: func === "sensory" /* 2차 감각에는 감각 소거 항목이 없음 (2026-12-01) */, teen: !!flags.teen, older: !!flags.older, dropDown: !!flags.dropDown, harmful: !!flags.harmful, sibKind: flags.harmful && flags.sib !== false ? (flags.sibKind || "") : "", sib: flags.harmful ? (flags.sib === undefined ? true : !!flags.sib) : false, aggr: flags.harmful ? (flags.aggr === undefined ? true : !!flags.aggr) : false, elope: !!flags.elope, grab: !!flags.grab, food: !!flags.food, objToo: !!flags.objToo, undress: !!flags.undress, seat: !!flags.seat, noSoundEx: !!flags.noSoundEx, oral: flags.oral === undefined ? null : !!flags.oral, adultAggr: !!flags.adultAggr, tan: func === "tangible" || secs.includes("tangible"), throwObj: !!flags.throwObj, tear: !!flags.tear, shout: !!flags.shout, vocal: !!flags.vocal, commMode: flags.commMode || "", classType: flags.classType || "", face: !!flags.face, classElope: !!flags.classElope, foodOnly: !!(flags.food && !flags.objToo && !/휴대폰|폰|태블릿|게임|기기/.test(flags.targetText || "")), painCheck: !!(flags.painCheck && func !== "physical" && !secs.includes("physical")) },
  };
}

// ── 라우터: #/fill/{token} 이면 외부 작성 페이지, 아니면 앱 ──
export default function App() {
  const [hash, setHash] = useState(typeof window !== "undefined" ? window.location.hash : "");
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // #/fill/{token}  (척도id는 토큰 안에 들어있으므로 토큰만 파싱)
  const m = hash.match(/^#\/fill\/(.+)$/);
  if (m) {
    // 경로가 #/fill/{scale}/{token} 형태일 수도 있어 마지막 세그먼트를 토큰으로 사용
    const parts = m[1].split("/");
    const token = parts[parts.length - 1];
    return <ExternalFillPage token={token} />;
  }
  return <MainApp />;
}

function MainApp() {
  // ── 인증 상태 (Supabase Auth) ──
  const [authUser, setAuthUser] = useState(null); // {id, email, name, role}
  const [authLoading, setAuthLoading] = useState(true);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPw, setLoginPw] = useState("");
  const [loginError, setLoginError] = useState("");

  // ── 데이터 ──
  const [cases, setCases] = useState([]);          // 화면에 보이는 전체(관리자=전체, 선생님=본인)
  const [loaded, setLoaded] = useState(false);
  const didHydrate = React.useRef(false);
  const hadCasesAtLoad = React.useRef(false);
  const [loadError, setLoadError] = useState("");      // 불러오기 실패 안내 (이때는 저장하지 않음)
  const [reloadTick, setReloadTick] = useState(0);
  const [openSection, setOpenSection] = useState(null); // 확인 대기 목록에서 열면 중재안 탭으로 바로
  const [openFunc, setOpenFunc] = useState(null);       // …그리고 요청한 기능으로
  const [saveStatus, setSaveStatus] = useState("idle"); // idle | saving | saved | error
  const casesRef = React.useRef([]);
  const baseRef = React.useRef([]);     // 마지막으로 서버와 맞춘 내 케이스
  const stampRef = React.useRef(null);  // 그때 서버 저장 시각
  const savingRef = React.useRef(false);
  const pendingRef = React.useRef(false);
  const sessionUidRef = React.useRef(null); // 지금 화면 자료의 주인 (로그아웃·계정 전환 시 비움)
  const sessionNoRef = React.useRef(0);      // 불러올 때마다·로그아웃할 때마다 1씩 늘어남 (예전 저장이 끼어들지 못하게)
  const [saveKick, setSaveKick] = useState(0);

  const [tab, setTab] = useState("center");
  const [selectedId, setSelectedId] = useState(null);
  const [abaLink, setAbaLink] = useState(() => (typeof window !== "undefined" ? readAbaLink() : null)); // 통합본에서 넘어온 아이
  const [photoCleanupOpen, setPhotoCleanupOpen] = useState(false); // 사진 보관함 정리 창 (원장님만)
  const [linkPrefill, setLinkPrefill] = useState(null); // 연결된 케이스가 없을 때 새 케이스 화면에 채울 값

  const isAdmin = authUser?.role === "admin";

  // 세션 복원 (앱 시작 시)
  useEffect(() => {
    (async () => {
      const user = await getCurrentUser();
      if (user?.id) {
        const meta = user.user_metadata || {};
        setAuthUser({
          id: user.id,
          email: user.email,
          name: meta.display_name || user.email.split("@")[0],
          role: meta.role || "therapist",
        });
      }
      setAuthLoading(false);
    })();
  }, []);

  // 로그인 성공 후 데이터 로드
  useEffect(() => {
    if (!authUser?.id) { setCases([]); setLoaded(false); didHydrate.current = false; sessionUidRef.current = null; baseRef.current = []; stampRef.current = null; return; }
    let cancelled = false;
    (async () => {
      setLoaded(false);
      setLoadError("");
      didHydrate.current = false;
      sessionUidRef.current = null;
      sessionNoRef.current += 1;
      // 내 케이스: 실패하면 화면을 비우고 저장을 막는다 (빈 목록으로 덮어쓰기 방지)
      const own = await casesLoad(authUser.id);
      if (cancelled) return;
      if (!own.ok) {
        setCases([]);
        setLoadError(own.broken
          ? "저장된 자료를 읽지 못했습니다. 자료를 지키기 위해 저장을 멈췄습니다. 원장님께 알려 주세요."
          : "자료를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.");
        setLoaded(true);
        return;
      }
      baseRef.current = own.list;
      stampRef.current = own.stamp;
      if (authUser.role === "admin") {
        // 관리자: 본인 것 + 모든 선생님 것 열람(합침). owner로 소유 구분.
        const all = [];
        // 본인 데이터
        own.list.forEach((c) => all.push({ ...c, _ownerId: authUser.id }));
        // 다른 선생님 데이터 (RPC 열람)
        try {
          const users = await adminListUsers();
          for (const t of (users || [])) {
            if (t.user_id === authUser.id) continue;
            try {
              const rows = await adminGetUserData(t.user_id);
              const row = (rows || []).find((r) => r.key === "cases");
              if (row?.value) { (JSON.parse(row.value) || []).forEach((c) => all.push({ ...c, _ownerId: t.user_id })); }
            } catch (e) {}
          }
        } catch (e) {}
        if (cancelled) return;
        setCases(all);
        hadCasesAtLoad.current = all.length > 0;
      } else {
        // 선생님: 본인 것만 (RLS 격리)
        const arr = own.list.map((c) => ({ ...c, _ownerId: authUser.id }));
        if (cancelled) return;
        setCases(arr);
        hadCasesAtLoad.current = arr.length > 0;
      }
      sessionUidRef.current = authUser.id;
      didHydrate.current = true;
      setSaveStatus("idle");
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [authUser?.id, reloadTick]);

  // 내 케이스만 골라 내부 표시를 뗀 것 (관리자가 열람 중인 남의 데이터는 저장 안 함)
  //  주인은 반드시 넘겨받은 번호로 고른다 (예전 화면에서 만든 저장이 새 사람 자료를 비우지 않게)
  const ownCleanFor = (uid, list) => (uid ? (list || []) : [])
    .filter((c) => (c._ownerId || uid) === uid)
    .map(({ _ownerId, ...rest }) => rest);

  // 합친 결과를 화면에 반영 (그사이 이 기기에서 더 고친 것이 있으면 그것도 살림)
  const applyMerged = (uid, snapshotMine, merged) => {
    if (sessionUidRef.current !== uid) return;
    setCases((prev) => {
      if (sessionUidRef.current !== uid) return prev;
      const others = prev.filter((c) => (c._ownerId || uid) !== uid);
      const nowMine = prev.filter((c) => (c._ownerId || uid) === uid).map(({ _ownerId, ...rest }) => rest);
      const finalMine = _sameJSON(nowMine, snapshotMine) ? merged : mergeCaseLists(snapshotMine, nowMine, merged);
      return [...finalMine.map((c) => ({ ...c, _ownerId: uid })), ...others];
    });
  };

  // 한 번 저장: 다른 기기가 먼저 저장했으면 합쳐서 다시 저장
  const saveOnce = async (uid, no) => {
    const alive = () => sessionUidRef.current === uid && sessionNoRef.current === no;
    if (!alive()) return false;
    let mine = ownCleanFor(uid, casesRef.current);
    if (_sameJSON(mine, baseRef.current)) return true; // 바뀐 것 없음
    for (let i = 0; i < 3; i++) {
      const res = await casesSave(mine, stampRef.current, uid);
      if (!alive()) return false;   // 그사이 로그아웃·계정 전환·다시 불러오기
      if (res.ok) { stampRef.current = res.stamp; baseRef.current = mine; return true; }
      if (!res.conflict) return false;
      const srv = await casesLoad(uid);
      if (!alive() || !srv.ok) return false;
      const merged = mergeCaseLists(baseRef.current, mine, srv.list);
      stampRef.current = srv.stamp;
      baseRef.current = srv.list;
      applyMerged(uid, mine, merged);
      mine = merged;
    }
    return false;
  };

  // 저장은 한 번에 하나씩, 끝나면 그사이 바뀐 것을 이어서 저장
  const saveNow = async () => {
    const uid = sessionUidRef.current;
    const no = sessionNoRef.current;
    if (!didHydrate.current || !uid) return;
    if (savingRef.current) { pendingRef.current = true; return; }
    savingRef.current = true;
    setSaveStatus("saving");
    let ok = true;
    try {
      do {
        pendingRef.current = false;
        ok = await saveOnce(uid, no);
      } while (ok && pendingRef.current && sessionUidRef.current === uid && sessionNoRef.current === no);
    } catch (e) { ok = false; }
    savingRef.current = false;
    if (sessionUidRef.current === uid && sessionNoRef.current === no) setSaveStatus(ok ? "saved" : "error");
    else if (sessionUidRef.current && pendingRef.current) setSaveKick((k) => k + 1); // 새 화면이 스스로 다시 저장하게 신호만 보냄
  };

  // cases 변경 시 자동 저장 (본인 소유분이 서버와 달라졌을 때만)
  useEffect(() => {
    casesRef.current = cases;
    if (!didHydrate.current || !sessionUidRef.current) return;
    if (_sameJSON(ownCleanFor(sessionUidRef.current, cases), baseRef.current)) {
      if (!savingRef.current) pendingRef.current = false; // 저장할 것이 없으면 기다림 표시도 내림
      return;
    }
    saveNow();
  }, [cases, saveKick]);

  // 다른 기기에서 쓰다 이 기기로 돌아오면, 서버에 새로 저장된 것을 먼저 가져와 합친다
  useEffect(() => {
    if (!authUser?.id) return;
    const onVisible = async () => {
      if (document.visibilityState !== "visible") return;
      const uid = sessionUidRef.current;
      const no = sessionNoRef.current;
      if (!didHydrate.current || !uid || savingRef.current || pendingRef.current) return;
      const stampBefore = stampRef.current;
      const srv = await casesLoad(uid);
      // 읽는 동안 이 기기에서 저장이 있었으면 합치지 않는다 (방금 저장한 것이 옛 내용에 밀리지 않게)
      if (!srv.ok || sessionUidRef.current !== uid || sessionNoRef.current !== no || savingRef.current || pendingRef.current || stampRef.current !== stampBefore) return;
      if (srv.stamp === stampRef.current) return;
      const mine = ownCleanFor(uid, casesRef.current);
      const merged = mergeCaseLists(baseRef.current, mine, srv.list);
      stampRef.current = srv.stamp;
      baseRef.current = srv.list;
      applyMerged(uid, mine, merged);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [authUser?.id]);

  // 화면을 다 그린 뒤 주소의 아이 번호를 지우고, 오래된 맡김 정보도 정리
  useEffect(() => { clearAbaLinkFromUrl(); clearBipHandoff(true); }, []);

  // 통합본에서 넘어온 아이: 로그인한 사람의 케이스에서 찾아 열거나, 없으면 새 케이스 화면을 띄운다
  //   2026-12: 원장님이 BIP를 켜 준 선생님도 통합본에서 열면 연결되게 (원장님 전용 조건 뺌, 가정 자료와 같게)
  useEffect(() => {
    if (!abaLink || !loaded || !authUser?.id || loadError) return;
    const mine = cases.filter((c) => (c._ownerId || authUser.id) === authUser.id);
    const found = mine.find((c) => String(c.abaChildId || "") === abaLink.cid);
    if (found) {
      setTab(found.type || "center");
      setSelectedId(found.id);
    } else {
      setSelectedId(null);
      setTab("center");
      setLinkPrefill({ abaChildId: abaLink.cid, name: abaLink.name, birth: abaLink.birth, behaviors: abaLink.behaviors || [] });
      const cid = abaLink.cid;
      fetchSurveyPrefill(cid).then((sp) => { if (sp) setLinkPrefill((p) => (p && String(p.abaChildId) === String(cid) ? { ...p, ...sp } : p)); });
    }
    try { localStorage.removeItem(BIP_HANDOFF_KEY); } catch (e) {}
    setAbaLink(null);
  }, [abaLink, loaded, authUser?.id, loadError]);

  // 저장 중이거나 실패한 채로 창을 닫으려 하면 한 번 묻는다
  useEffect(() => {
    const onLeave = (e) => {
      if (savingRef.current || saveStatus === "error") { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [saveStatus]);

  // ── 로그인 처리 ──
  const handleLogin = async () => {
    const email = loginEmail.trim();
    const pw = loginPw.trim();
    if (!email || !pw) { setLoginError("이메일과 비밀번호를 입력하세요."); return; }
    setLoginError("");
    const result = await signInWithPassword(email, pw);
    if (result.error) {
      const err = result.error.toLowerCase();
      if (err.includes("invalid") || err.includes("credential")) setLoginError("이메일 또는 비밀번호가 일치하지 않습니다.");
      else if (err.includes("not confirmed")) setLoginError("이메일 확인이 필요합니다. 관리자에게 문의하세요.");
      else setLoginError(result.error);
      return;
    }
    const user = result.user;
    const meta = user?.user_metadata || {};
    setAuthUser({
      id: user.id,
      email: user.email,
      name: meta.display_name || user.email.split("@")[0],
      role: meta.role || "therapist",
    });
    setLoginEmail(""); setLoginPw("");
  };

  const handleLogout = async () => {
    if (savingRef.current || saveStatus === "error") {
      const go = window.confirm(saveStatus === "error"
        ? "저장되지 않은 내용이 있습니다. 그래도 로그아웃할까요?\n(취소를 누르고 위쪽 '다시 시도'를 먼저 눌러 보시는 편이 좋습니다)"
        : "아직 저장 중입니다. 지금 로그아웃하면 마지막 변경이 저장되지 않을 수 있습니다. 그래도 로그아웃할까요?");
      if (!go) return;
    }
    sessionUidRef.current = null;   // 이후 끝나는 저장은 모두 멈춤
    sessionNoRef.current += 1;
    didHydrate.current = false;
    pendingRef.current = false;
    setAuthUser(null);
    setCases([]);
    setSelectedId(null);
    setLinkPrefill(null);
    setLoadError("");
    setSaveStatus("idle");
    baseRef.current = [];
    stampRef.current = null;
    setLoginEmail(""); setLoginPw(""); setLoginError("");
    await signOut();
  };

  // 로딩 중
  if (authLoading) {
    return (
      <div style={{ minHeight: "100vh", background: PKL, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Pretendard', -apple-system, sans-serif", color: MUTE }}>
        불러오는 중...
      </div>
    );
  }

  // 로그인 전
  if (!authUser) {
    return (
      <AuthGate
        email={loginEmail} setEmail={setLoginEmail}
        pw={loginPw} setPw={setLoginPw}
        error={loginError} onLogin={handleLogin}
      />
    );
  }

  const current = { role: authUser.role, name: authUser.name };
  const saveProps = { saveStatus, onRetrySave: () => saveNow() };

  // 자료를 불러오지 못한 경우: 빈 화면으로 쓰다가 덮어쓰지 않도록 여기서 멈춘다
  if (loadError) {
    return (
      <div style={{ minHeight: "100vh", background: PKL, fontFamily: "'Pretendard', -apple-system, sans-serif", color: INK, display: "flex", flexDirection: "column" }}>
        <Header current={current} isAdmin={isAdmin} onLogout={handleLogout} />
        <div style={{ flex: 1, maxWidth: 520, margin: "0 auto", width: "100%", boxSizing: "border-box", padding: "60px 16px" }}>
          <div style={{ background: "#fff", borderRadius: 16, padding: 24, textAlign: "center", boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
            <div style={{ fontSize: 30, marginBottom: 10 }}>⚠️</div>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 8 }}>자료를 열지 못했습니다</div>
            <div style={{ fontSize: 13.5, color: MUTE, lineHeight: 1.7, marginBottom: 18 }}>{loadError}<br />저장된 자료는 그대로 남아 있습니다.</div>
            <button onClick={() => setReloadTick((t) => t + 1)} style={{ ...btnPrimary, padding: "11px 22px" }}>다시 불러오기</button>
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  // 소유 판별: 관리자여도 본인 소유(_ownerId===authUser.id)만 수정 가능
  const canEdit = (c) => (c._ownerId || authUser.id) === authUser.id;

  // 화면에 보이는 케이스 (탭 기준). 관리자=전체, 선생님=본인(이미 본인만 로드됨)
  const visible = cases.filter((c) => c.type === tab);

  const selectedCase = selectedId ? cases.find((c) => c.id === selectedId) : null;

  // 기록/평가/케이스 헬퍼 (본인 소유만 수정)
  const addRecord = (caseId, rec) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, records: [{ ...rec, id: Date.now() }, ...(c.records || [])] } : c));
  const updateRecord = (caseId, recId, rec) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, records: (c.records || []).map((r) => r.id === recId ? { ...r, ...rec, id: r.id } : r) } : c));
  const updateAssessment = (caseId, asmtId, asmt) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, assessments: (c.assessments || []).map((a) => a.id === asmtId ? { ...a, ...asmt, id: a.id } : a) } : c));
  const removeRecord = (caseId, recId) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, records: (c.records || []).filter((r) => r.id !== recId) } : c));
  const addAssessment = (caseId, asmt) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, assessments: [{ ...asmt, id: Date.now() }, ...(c.assessments || [])] } : c));
  const removeAssessment = (caseId, asmtId) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, assessments: (c.assessments || []).filter((a) => a.id !== asmtId) } : c));
  const updateCase = (caseId, patch) =>
    setCases((prev) => prev.map((c) => c.id === caseId && canEdit(c) ? { ...c, ...patch, _mt: Date.now() } : c));

  const removeCase = (caseId) => {
    setCases((prev) => {
      const target = prev.find((c) => c.id === caseId);
      if (target && !canEdit(target)) return prev; // 남의 케이스는 삭제 불가
      const next = prev.filter((c) => c.id !== caseId);
      hadCasesAtLoad.current = next.filter((c) => (c._ownerId || authUser.id) === authUser.id).length > 0;
      return next;
    });
    setSelectedId(null);
  };

  // 상세 화면
  if (selectedCase) {
    const editable = canEdit(selectedCase);
    return (
      <div style={{ minHeight: "100vh", background: PKL, fontFamily: "'Pretendard', -apple-system, sans-serif", color: INK, display: "flex", flexDirection: "column" }}>
        <Header current={current} isAdmin={isAdmin} onLogout={handleLogout} {...saveProps} />
        <div style={{ flex: 1, maxWidth: 860, margin: "0 auto", width: "100%", boxSizing: "border-box", padding: "0 16px 40px" }}>
          <CaseDetail
            c={selectedCase}
            isAdmin={isAdmin}
            readOnly={!editable}
            initialSection={openSection}
            initialFunc={openFunc}
            onBack={() => { setSelectedId(null); setOpenSection(null); setOpenFunc(null); }}
            onAddRecord={(rec) => addRecord(selectedCase.id, rec)}
            onRemoveRecord={(recId) => removeRecord(selectedCase.id, recId)}
            onUpdateRecord={(recId, rec) => updateRecord(selectedCase.id, recId, rec)}
            onUpdateAssessment={(aid, asmt) => updateAssessment(selectedCase.id, aid, asmt)}
            onAddAssessment={(asmt) => addAssessment(selectedCase.id, asmt)}
            onRemoveAssessment={(aid) => removeAssessment(selectedCase.id, aid)}
            onUpdateCase={(patch) => updateCase(selectedCase.id, patch)}
            onRemoveCase={() => removeCase(selectedCase.id)}
          />
        </div>
        <Footer />
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: PKL, fontFamily: "'Pretendard', -apple-system, sans-serif", color: INK, display: "flex", flexDirection: "column" }}>
      <Header current={current} isAdmin={isAdmin} onLogout={handleLogout} {...saveProps} />

      <div style={{ flex: 1, maxWidth: 860, margin: "0 auto", width: "100%", boxSizing: "border-box", padding: "0 16px 40px" }}>
        {isAdmin && <AdminPanel />}
        {isAdmin && loaded && <ApprovalQueue cases={cases} onOpen={(c, func) => { setTab(c.type); setOpenSection("bip"); setOpenFunc(func || null); setSelectedId(c.id); }} />}

        <div style={{ display: "flex", gap: 8, margin: "18px 0" }}>
          <TabBtn active={tab === "center"} onClick={() => setTab("center")}>
            센터 아동 <Badge>{cases.filter((c) => c.type === "center").length}</Badge>
          </TabBtn>
          <TabBtn active={tab === "pbs"} onClick={() => setTab("pbs")}>
            PBS 아동 <Badge>{cases.filter((c) => c.type === "pbs").length}</Badge>
          </TabBtn>
        </div>

        <CaseList
          tab={tab}
          isAdmin={isAdmin}
          cases={visible}
          onSelect={(id) => setSelectedId(id)}
          prefill={tab === "center" ? linkPrefill : null}
          onPrefillDone={() => setLinkPrefill(null)}
          onPhotoCleanup={authUser.role === "admin" ? () => setPhotoCleanupOpen(true) : null}
          // 통합본에서 왔는데 이름이 같은 내 케이스(아직 연결 안 됨)가 있으면, 새로 만들지 않고 그 케이스에 연결할 수 있게 한다
          linkCandidates={tab === "center" && linkPrefill ? cases.filter((c) => (c._ownerId || authUser.id) === authUser.id && c.type === "center" && !c.abaChildId
            && String(c.name || "").replace(/\s/g, "") && String(c.name || "").replace(/\s/g, "") === String(linkPrefill.name || "").replace(/\s/g, "")) : []}
          onLinkExisting={(id) => {
            if (!linkPrefill) return;
            updateCase(id, { abaChildId: String(linkPrefill.abaChildId) });
            setSelectedId(id); setLinkPrefill(null);
          }}
          onAdd={(nc) => {
            if (nc.abaChildId) {
              const dup = cases.find((c) => (c._ownerId || authUser.id) === authUser.id && String(c.abaChildId || "") === String(nc.abaChildId));
              if (dup) { setSelectedId(dup.id); return; } // 다른 탭에서 이미 만든 경우 겹쳐 만들지 않음
            }
            const newId = Date.now();
            setCases((prev) => { hadCasesAtLoad.current = true; return [...prev, { ...nc, id: newId, type: tab, owner: authUser.name, _ownerId: authUser.id, createdAt: today(), records: [], assessments: [] }]; });
            if (nc.abaChildId) setSelectedId(newId); // 통합본에서 만든 케이스는 저장하자마자 연다
          }}
        />
      </div>

      {photoCleanupOpen && authUser.role === "admin" && (
        <PhotoCleanupModal uid={authUser.id} cases={cases}
          busy={savingRef.current || saveStatus === "saving" || saveStatus === "error"}
          onClose={() => setPhotoCleanupOpen(false)} />
      )}
      <Footer />
    </div>
  );
}

// ── 인증 게이트: 이메일+비번 로그인 ───────
function AuthGate({ email, setEmail, pw, setPw, error, onLogin }) {
  const [busy, setBusy] = useState(false);
  const doLogin = async () => {
    setBusy(true);
    try { await onLogin(); } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: "100vh", background: `linear-gradient(160deg, ${PKL} 0%, #fff 100%)`, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Pretendard', -apple-system, sans-serif", padding: 16 }}>
      <div style={{ width: "100%", maxWidth: 370, background: "#fff", borderRadius: 20, padding: 32, boxShadow: "0 12px 40px rgba(212,114,138,0.15)" }}>
        <div style={{ textAlign: "center", marginBottom: 22 }}>
          <div style={{ width: 60, height: 60, margin: "0 auto 10px", borderRadius: 15, background: PKL, border: `2px solid ${PK}`, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
            <img src={LOGO_B64} alt="검단ABA언어행동연구소 로고" style={{ width: "82%", height: "82%", objectFit: "contain" }} />
          </div>
          <div style={{ fontWeight: 800, fontSize: 20, color: INK }}>BIP Maker</div>
          <div style={{ fontSize: 13, color: MUTE, marginTop: 4 }}>도전행동 평가 · 중재 도구</div>
        </div>

        {/* 브라우저 자동완성 차단용 미끼 필드 (화면에 보이지 않음) */}
        <input type="text" name="username" tabIndex={-1} aria-hidden="true" autoComplete="username" style={{ position: "absolute", opacity: 0, height: 0, width: 0, pointerEvents: "none", zIndex: -1 }} />
        <input type="password" name="password" tabIndex={-1} aria-hidden="true" autoComplete="current-password" style={{ position: "absolute", opacity: 0, height: 0, width: 0, pointerEvents: "none", zIndex: -1 }} />
        <Field label="이메일" value={email} onChange={setEmail} placeholder="이메일" type="email" autoComplete="off" />
        <Field label="비밀번호" value={pw} onChange={setPw} type="password" placeholder="비밀번호" onEnter={doLogin} autoComplete="new-password" />
        {error && <div style={{ color: PKD, fontSize: 12, marginBottom: 8 }}>{error}</div>}
        <button onClick={doLogin} disabled={busy} style={{ ...btnPrimary, width: "100%", marginTop: 6, opacity: busy ? 0.6 : 1 }}>
          {busy ? "확인 중..." : "로그인"}
        </button>

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: "1px dashed #e8d0d6", fontSize: 10.5, color: MUTE, textAlign: "center", lineHeight: 1.6 }}>
          계정이 필요하면 연구소 관리자에게 문의하세요.
        </div>
        <div style={{ marginTop: 12, fontSize: 10, color: "#bbb", textAlign: "center" }}>
          {COPYRIGHT}
        </div>
      </div>
    </div>
  );
}

// ── 헤더 ────────────────────────────────────────
function SaveBadge({ status, onRetry }) {
  if (status === "saving") return <span style={{ fontSize: 11, color: MUTE }}>저장 중…</span>;
  if (status === "saved") return <span style={{ fontSize: 11, color: "#5E9E5D" }}>✓ 저장됨</span>;
  if (status === "error") return (
    <button onClick={onRetry} style={{ fontSize: 11, fontWeight: 700, color: "#fff", background: "#D85A5A", border: "none", borderRadius: 12, padding: "4px 10px", cursor: "pointer", fontFamily: "inherit" }}>
      ⚠ 저장 안 됨 · 다시 시도
    </button>
  );
  return null;
}

function Header({ current, isAdmin, onLogout, saveStatus, onRetrySave }) {
  return (
    <div style={{ background: "#fff", borderBottom: `1px solid ${PKL}`, position: "sticky", top: 0, zIndex: 10 }}>
      <div style={{ maxWidth: 860, margin: "0 auto", padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ width: 38, height: 38, borderRadius: 10, background: PKL, border: `1.5px solid ${PK}`, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 }}>
          <img src={LOGO_B64} alt="로고" style={{ width: "82%", height: "82%", objectFit: "contain" }} />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: 16 }}>BIP Maker</div>
          <div style={{ fontSize: 11, color: MUTE }}>도전행동 평가 · 중재 도구</div>
        </div>
        {saveStatus && saveStatus !== "idle" && <SaveBadge status={saveStatus} onRetry={onRetrySave} />}
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: isAdmin ? PKD : INK }}>
            {isAdmin ? "👑 " : "👩‍🏫 "}{current.name}
          </div>
          <button onClick={onLogout} style={{ fontSize: 11, color: MUTE, background: "none", border: "none", cursor: "pointer", padding: 0, marginTop: 2 }}>
            로그아웃
          </button>
        </div>
      </div>
    </div>
  );
}

// ── 관리자 패널: 선생님 계정 추가/삭제 ──────────
// 원장 첫 화면: 선생님이 확인을 요청했고 아직 확인하지 않은 BIP 목록
function ApprovalQueue({ cases, onOpen }) {
  const [items, setItems] = useState(null);
  const casesRef = React.useRef(cases);
  casesRef.current = cases;
  const caseIdsKey = cases.map((x) => `${x._ownerId || ""}:${x.id}`).join(",");
  const load = React.useCallback(async () => {
    setItems(null);
    const reqs = await listStore("request::");
    const aps = await Promise.all(reqs.map((r) => bipStore.get(String(r._key).replace(SKEY("request::"), "approval::"))));
    const pending = [];
    reqs.forEach((r, i) => {
      const ap = aps[i];
      // 확인함: 요청 때 내용 그대로 확인했거나, 요청보다 나중에 확인한 경우 (확인 취소는 hash가 비어 있음)
      if (ap && ap.hash && (ap.hash === r.hash || String(ap.at) >= String(r.at))) return;
      const c = casesRef.current.find((x) => String(x.id) === String(r.caseId) && (x._ownerId || "") === (r.ownerId || ""));
      pending.push({ ...r, c: c || null });
    });
    pending.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    setItems(pending);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseIdsKey]);
  useEffect(() => { load(); }, [load]);
  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: "14px 16px", marginTop: 14, boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: items && items.length ? 10 : 0 }}>
        <span style={{ fontWeight: 700, fontSize: 14 }}>📝 확인 기다리는 BIP {items ? `${items.length}건` : ""}</span>
        <button onClick={load} style={{ marginLeft: "auto", fontSize: 11.5, color: MUTE, background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>↻ 새로고침</button>
      </div>
      {items === null && <div style={{ fontSize: 12.5, color: MUTE, marginTop: 6 }}>불러오는 중…</div>}
      {items && items.length === 0 && <div style={{ fontSize: 12.5, color: MUTE, marginTop: 6 }}>지금 확인을 기다리는 BIP가 없습니다.</div>}
      {items && items.length > 0 && (
        <div style={{ display: "grid", gap: 6 }}>
          {items.map((it) => (
            <button key={it._key} onClick={() => { if (it.c) onOpen(it.c, it.func); else window.alert("원장님 화면을 연 뒤에 새로 만든 케이스입니다. 페이지를 새로고침한 뒤 다시 눌러 주세요."); }} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: "#FFF9FA", border: `1px solid ${PKL}`, borderRadius: 10, padding: "9px 12px", cursor: "pointer", fontSize: 13, color: INK }}>
              <b>{it.child || it.c.name}</b>
              <span style={{ color: MUTE, fontSize: 12 }}>{it.setting === "school" ? "학교" : "센터"} · {it.funcName}{!it.c ? " · 새로고침 필요" : ""}</span>
              <span style={{ marginLeft: "auto", color: MUTE, fontSize: 11.5 }}>{it.teacher ? `${it.teacher} 선생님 · ` : ""}{new Date(it.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminPanel() {
  const [open, setOpen] = useState(false);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const refresh = async () => {
    setLoading(true);
    const list = await adminListUsers();
    setUsers(list || []);
    setLoading(false);
  };

  useEffect(() => { if (open) refresh(); }, [open]);

  const add = async () => {
    const em = email.trim().toLowerCase();
    const nm = name.trim();
    if (!em || !em.includes("@")) return setMsg("올바른 이메일을 입력해 주세요.");
    if (!nm) return setMsg("선생님 이름을 입력해 주세요.");
    if (pw.length < 6) return setMsg("비밀번호는 6자 이상이어야 해요.");
    if (users.some((u) => u.email === em)) return setMsg("이미 등록된 이메일이에요.");
    setBusy(true);
    const result = await adminCreateUser(em, pw, nm);
    setBusy(false);
    if (result.error) return setMsg(result.error);
    setEmail(""); setName(""); setPw("");
    setMsg(`✓ ${nm} 선생님 계정을 추가했어요.`);
    await refresh();
  };

  const del = async (u) => {
    if (u.role === "admin") return;
    if (!window.confirm(`${u.display_name || u.email} 계정을 삭제할까요?`)) return;
    setBusy(true);
    const result = await adminDeleteUser(u.user_id);
    setBusy(false);
    if (result.error) return setMsg(result.error);
    setMsg("계정을 삭제했어요.");
    await refresh();
  };

  const resetPw = async (u) => {
    const np = window.prompt(`${u.display_name || u.email}의 새 비밀번호 (6자 이상)`);
    if (np == null) return;
    if (np.trim().length < 6) return setMsg("비밀번호는 6자 이상이어야 해요.");
    setBusy(true);
    const result = await adminUpdateUserPassword(u.user_id, np.trim());
    setBusy(false);
    setMsg(result.error ? result.error : "비밀번호를 변경했어요.");
  };

  return (
    <div style={{ background: "#fff", borderRadius: 14, marginTop: 18, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", overflow: "hidden" }}>
      <button onClick={() => setOpen((v) => !v)} style={{ width: "100%", padding: "13px 16px", background: "none", border: "none", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, fontWeight: 700, color: PKD }}>
        <span>⚙️ 선생님 계정 관리 <span style={{ color: MUTE, fontWeight: 400, fontSize: 12 }}>({users.length}명)</span></span>
        <span style={{ color: MUTE }}>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ padding: "0 16px 16px", borderTop: `1px solid ${PKL}` }}>
          <div style={{ display: "grid", gap: 6, margin: "12px 0" }}>
            {loading && <div style={{ fontSize: 12.5, color: MUTE }}>불러오는 중...</div>}
            {!loading && users.length === 0 && <div style={{ fontSize: 12.5, color: MUTE }}>계정이 없어요.</div>}
            {users.map((u) => (
              <div key={u.user_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: PKL, borderRadius: 8, padding: "8px 12px", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontSize: 13.5, fontWeight: 600, minWidth: 0 }}>
                  {u.role === "admin" ? "👑 " : "👩‍🏫 "}{u.display_name || u.email}
                  <span style={{ color: MUTE, fontWeight: 400, fontSize: 11.5, marginLeft: 6 }}>{u.email}</span>
                </span>
                <span style={{ display: "flex", gap: 6 }}>
                  <button onClick={() => resetPw(u)} disabled={busy} style={{ fontSize: 11.5, color: PKD, background: "none", border: `1px solid ${PK}`, borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>비번변경</button>
                  {u.role !== "admin" && <button onClick={() => del(u)} disabled={busy} style={{ fontSize: 11.5, color: PKD, background: "none", border: `1px solid ${PK}`, borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>삭제</button>}
                </span>
              </div>
            ))}
          </div>
          <div style={{ display: "grid", gap: 8, marginTop: 4 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 140px" }}>
                <div style={{ fontSize: 11, color: MUTE, marginBottom: 4, fontWeight: 600 }}>이메일</div>
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="예: teacher@geomdan.com" style={inputStyle} />
              </div>
              <div style={{ flex: "1 1 100px" }}>
                <div style={{ fontSize: 11, color: MUTE, marginBottom: 4, fontWeight: 600 }}>선생님 이름</div>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 이선생" style={inputStyle} />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 120px" }}>
                <div style={{ fontSize: 11, color: MUTE, marginBottom: 4, fontWeight: 600 }}>초기 비밀번호</div>
                <input value={pw} onChange={(e) => setPw(e.target.value)} type="password" placeholder="6자 이상" style={inputStyle} />
              </div>
              <button onClick={add} disabled={busy} style={{ ...btnPrimary, flexShrink: 0, opacity: busy ? 0.6 : 1 }}>
                {busy ? "..." : "추가"}
              </button>
            </div>
          </div>
          {msg && <div style={{ fontSize: 12, color: msg.startsWith("✓") ? "#2e8b57" : PKD, marginTop: 8 }}>{msg}</div>}
        </div>
      )}
    </div>
  );
}

// ── 케이스 목록 + 추가 ──────────────────────────
function CaseList({ tab, isAdmin, cases, onAdd, onSelect, prefill, onPrefillDone, linkCandidates = [], onLinkExisting, onPhotoCleanup }) {
  const [adding, setAdding] = useState(false);
  const isPbs = tab === "pbs";
  const linking = !!(prefill && !isPbs);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>{isPbs ? "PBS 컨설팅 아동" : "센터 아동"} 목록</div>
        {!linking && <button onClick={() => setAdding((v) => !v)} style={btnPrimary}>{adding ? "닫기" : "+ 새 케이스"}</button>}
      </div>

      {linking && linkCandidates.length > 0 && (
        <div data-testid="link-existing" style={{ background: "#EEF4FB", border: "1px solid #C9DAF0", borderRadius: 14, padding: 14, marginBottom: 12 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: "#3E5F8A" }}>🔗 이미 있는 케이스와 연결할 수 있어요</div>
          <div style={{ fontSize: 12, color: "#5A6B80", marginTop: 4, lineHeight: 1.6 }}>BIP에 이름이 같은 케이스가 있습니다. 같은 아이라면 연결해 주세요. 연결하면 새로 만들지 않고 이 케이스가 통합본 아이와 이어집니다.</div>
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {linkCandidates.map((c) => (
              <div key={c.id} style={{ background: "#fff", borderRadius: 10, padding: "10px 12px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{c.name} {ageOf(c) ? <span style={{ fontSize: 12, color: MUTE, fontWeight: 400 }}>· {ageOf(c)}</span> : null}</div>
                  <div style={{ fontSize: 12, color: INK, marginTop: 2 }}>🎯 {c.target || "목표행동 미설정"}</div>
                  <div style={{ fontSize: 11, color: MUTE, marginTop: 2 }}>등록 {c.createdAt || "-"}{(c.records || []).length ? ` · 기록 ${(c.records || []).length}건` : ""}</div>
                </div>
                <button onClick={() => onLinkExisting && onLinkExisting(c.id)} style={{ ...btnPrimary, background: "#5B7FB0", padding: "7px 14px", fontSize: 13 }}>이 케이스와 연결</button>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11.5, color: "#5A6B80", marginTop: 10 }}>다른 아이라면 아래에서 새 케이스로 만드시면 됩니다.</div>
        </div>
      )}
      {linking && (
        <AddForm key={"link-" + prefill.abaChildId} isPbs={false} prefill={prefill}
          onCancel={() => onPrefillDone && onPrefillDone()}
          onAdd={(c) => { onAdd(c); onPrefillDone && onPrefillDone(); }} />
      )}
      {adding && !linking && <AddForm isPbs={isPbs} onAdd={(c) => { onAdd(c); setAdding(false); }} />}

      {cases.length === 0 && !adding && !linking && (
        <div style={{ textAlign: "center", padding: "50px 20px", color: MUTE, background: "#fff", borderRadius: 16 }}>
          아직 등록된 케이스가 없어요.<br /><span style={{ fontSize: 13 }}>+ 새 케이스로 첫 아동을 추가해 보세요.</span>
        </div>
      )}

      <div style={{ display: "grid", gap: 10 }}>
        {cases.map((c) => <CaseCard key={c.id} c={c} isPbs={isPbs} isAdmin={isAdmin} onSelect={onSelect} />)}
      </div>
      {isAdmin && !isPbs && onPhotoCleanup && !linking && (
        <div style={{ textAlign: "right", marginTop: 10 }}>
          <button onClick={onPhotoCleanup} style={{ border: "none", background: "transparent", color: MUTE, fontSize: 12, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", padding: 4 }}>🧹 사진 보관함 정리</button>
        </div>
      )}
    </div>
  );
}

function CaseCard({ c, isPbs, isAdmin, onSelect }) {
  const recCount = (c.records || []).length;
  return (
    <div onClick={() => onSelect(c.id)} style={{ background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: 16 }}>
          {c.name} {ageOf(c) ? <span style={{ fontSize: 12, color: MUTE, fontWeight: 400 }}>· {ageOf(c)}</span> : null}
        </div>
        {isPbs && c.school && <div style={{ fontSize: 12, color: PKD, marginTop: 2 }}>{c.school}</div>}
        <div style={{ fontSize: 13, color: INK, marginTop: 6 }}>🎯 목표행동: <b>{c.target || "미설정"}</b></div>
        <div style={{ fontSize: 11, color: MUTE, marginTop: 4 }}>
          등록 {c.createdAt}{isAdmin && c.owner && ` · 담당 ${c.owner}`}
          {recCount > 0 && <span style={{ color: PKD }}> · 기록 {recCount}건</span>}
        </div>
      </div>
      <div style={{ color: PK, fontSize: 20 }}>›</div>
    </div>
  );
}

// ── 케이스 상세: ABC 기록 + 도전행동(횟수·강도) ──
const SEVERITY = [
  { v: "경도", label: "경도", desc: "파괴적이지만 위험은 거의 없음", color: "#7FB77E" },
  { v: "중등도", label: "중등도", desc: "재산 손해 또는 경미한 부상", color: "#E8A33D" },
  { v: "중도", label: "중도", desc: "보건·안전에 대한 중대한 위협", color: "#D85A5A" },
];

function CaseDetail({ c, isAdmin, readOnly = false, initialSection = null, initialFunc = null, onBack, onAddRecord, onRemoveRecord, onUpdateRecord, onAddAssessment, onRemoveAssessment, onUpdateAssessment, onUpdateCase, onRemoveCase }) {
  const [showForm, setShowForm] = useState(false);
  const [editAsmt, setEditAsmt] = useState(null);   // 응답을 고치는 중인 평가
  const [editInfo, setEditInfo] = useState(false);  // 케이스 정보 수정 중
  const [section, setSection] = useState(initialSection || "record"); // record | assess | bip
  const [runningScale, setRunningScale] = useState(null); // 진행 중인 척도 id
  const [confirmDel, setConfirmDel] = useState(false);
  const [abcSubs, setAbcSubs] = useState([]);        // 받은 외부 ABC 제출
  const [abcSubsLoading, setAbcSubsLoading] = useState(false);
  const [abcImporting, setAbcImporting] = useState(null); // 반영 중인 sid
  const records = c.records || [];
  const assessments = c.assessments || [];
  const isPbs = c.type === "pbs";

  // 받은 외부 제출 중 ABC만 불러오기
  const loadAbcSubs = React.useCallback(async () => {
    setAbcSubsLoading(true);
    const list = await listExternalSubmissions(c.id);
    const abcOnly = (list || []).filter((s) => s.scaleId === "ABC");
    abcOnly.sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
    setAbcSubs(abcOnly);
    setAbcSubsLoading(false);
  }, [c.id]);

  useEffect(() => { loadAbcSubs(); }, [loadAbcSubs]);

  // 받은 ABC 1건 → 케이스 기록으로 반영 + 원본 삭제
  const importAbc = async (sub) => {
    setAbcImporting(sub.sid);
    const r = sub.record || {};
    onAddRecord({
      datetime: r.when || "",
      antecedent: r.antecedent || "",
      behavior: r.behavior || "",
      consequence: r.consequence || "",
      count: r.count || "1",
      severity: r.severity || "",
      by: sub.writer || "외부",
      source: "external",
    });
    await deleteExternalSubmission(c.id, sub.sid);
    setAbcSubs((prev) => prev.filter((x) => x.sid !== sub.sid));
    setAbcImporting(null);
  };

  const dismissAbc = async (sub) => {
    if (!window.confirm("받은 ABC 기록을 삭제할까요?\n작성자: " + (sub.writer || "외부") + "\n삭제하면 되돌릴 수 없습니다.")) return;
    await deleteExternalSubmission(c.id, sub.sid);
    setAbcSubs((prev) => prev.filter((x) => x.sid !== sub.sid));
  };

  // 요약 통계
  const totalCount = records.reduce((s, r) => s + (Number(r.count) || 1), 0);
  const sevCount = { 경도: 0, 중등도: 0, 중도: 0 };
  records.forEach((r) => { if (r.severity) sevCount[r.severity] = (sevCount[r.severity] || 0) + 1; });

  // 평가 진행 화면 (새 평가 또는 응답 고치기)
  if (runningScale || editAsmt) {
    return (
      <AssessmentRunner
        scaleId={editAsmt ? editAsmt.scaleId : runningScale}
        caseId={c.id}
        childName={c.name}
        target={c.target}
        initialAnswers={editAsmt ? editAsmt.answers : null}
        initialPreInfo={editAsmt ? editAsmt.preInfo : null}
        initialDate={editAsmt ? editAsmt.date : null}
        initialBy={editAsmt ? (editAsmt.by || editAsmt.writer || "") : ""}
        isEdit={!!editAsmt}
        onCancel={() => { setRunningScale(null); setEditAsmt(null); }}
        onComplete={(asmt) => {
          if (editAsmt) onUpdateAssessment && onUpdateAssessment(editAsmt.id, { ...asmt, editedAt: today() });
          else onAddAssessment(asmt);
          setRunningScale(null); setEditAsmt(null); setSection("assess");
        }}
      />
    );
  }

  return (
    <div>
      {/* 상단: 뒤로가기 + 삭제 */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "16px 0 10px" }}>
        <button onClick={onBack} style={{ background: "none", border: "none", color: PKD, fontSize: 14, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", gap: 4 }}>
          ‹ 목록으로
        </button>
        {!readOnly && (
          <button onClick={() => setConfirmDel(true)} style={{ background: "none", border: "none", color: MUTE, fontSize: 12.5, cursor: "pointer" }}>
            🗑 케이스 삭제
          </button>
        )}
      </div>

      {readOnly && (
        <div style={{ background: "#EEF3FB", border: "1px solid #C9D8F0", color: "#4A6A9E", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, marginBottom: 12, lineHeight: 1.6 }}>
          👀 <b>열람 전용</b>{c.owner ? ` · 담당 ${c.owner} 선생님` : ""} — 다른 선생님의 케이스여서 보기만 할 수 있습니다. 기록·평가 추가와 삭제, 중재안 편집은 담당 선생님 계정에서 하시면 됩니다.
        </div>
      )}

      {confirmDel && (
        <ConfirmModal
          title="케이스를 삭제할까요?"
          message={`'${c.name}' 케이스의 모든 기록·평가·중재안이 함께 삭제됩니다. 이 작업은 되돌릴 수 없어요.`}
          confirmLabel="삭제"
          onConfirm={onRemoveCase}
          onCancel={() => setConfirmDel(false)}
        />
      )}

      <div style={{ background: "#fff", borderRadius: 16, padding: 20, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 20 }}>{c.name}</div>
            <div style={{ fontSize: 13, color: MUTE, marginTop: 3 }}>
              {[c.birth, ageOf(c), isPbs ? c.school : ""].filter(Boolean).join(" · ")}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: "#fff", background: isPbs ? "#7B9BD8" : PK, padding: "4px 10px", borderRadius: 20 }}>
              {isPbs ? "PBS" : "센터"}
            </span>
            {!readOnly && !editInfo && (
              <button onClick={() => setEditInfo(true)} style={{ ...btnGhost, padding: "5px 10px", fontSize: 11.5 }}>✏️ 정보 수정</button>
            )}
          </div>
        </div>
        <div style={{ marginTop: 12, padding: "10px 14px", background: PKL, borderRadius: 10, fontSize: 13.5 }}>
          🎯 목표행동: <b>{c.target || "미설정"}</b>
        </div>
        {isAdmin && c.owner && <div style={{ fontSize: 11, color: MUTE, marginTop: 8 }}>담당 {c.owner} · 등록 {c.createdAt}</div>}
        {c.abaChildId && <div style={{ fontSize: 11, color: "#4A6A9E", marginTop: 4 }}>🔗 통합본 아동 기록과 연결됨</div>}
      </div>

      {editInfo && !readOnly && (
        <AddForm isPbs={isPbs} initial={c}
          onCancel={() => setEditInfo(false)}
          onAdd={(patch) => { onUpdateCase(patch); setEditInfo(false); }} />
      )}

      {/* 섹션 전환 */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <SectionBtn active={section === "record"} onClick={() => setSection("record")}>
          📋 기록 <Badge>{records.length}</Badge>
        </SectionBtn>
        <SectionBtn active={section === "assess"} onClick={() => setSection("assess")}>
          🧩 평가 <Badge>{assessments.length}</Badge>
        </SectionBtn>
        <SectionBtn active={section === "bip"} onClick={() => setSection("bip")}>
          📝 중재안
        </SectionBtn>
      </div>

      {section === "record" && (
        <>
          {/* 요약 카드 */}
          {records.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 16 }}>
              <StatBox label="총 발생" value={totalCount} unit="회" />
              <StatBox label="경도" value={sevCount.경도} unit="건" color="#7FB77E" />
              <StatBox label="중등도" value={sevCount.중등도} unit="건" color="#E8A33D" />
              <StatBox label="중도" value={sevCount.중도} unit="건" color="#D85A5A" />
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>도전행동 기록 <span style={{ color: MUTE, fontWeight: 400, fontSize: 13 }}>({records.length})</span></div>
            {!readOnly && <button onClick={() => setShowForm((v) => !v)} style={btnPrimary}>{showForm ? "닫기" : "+ 기록 추가"}</button>}
          </div>

          {showForm && !readOnly && <RecordForm onSave={(rec) => { onAddRecord(rec); setShowForm(false); }} />}

          {!readOnly && <AbcLinkBox c={c} />}

          {(abcSubsLoading || abcSubs.length > 0) && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10, color: PKD }}>
                📩 받은 ABC 기록 <span style={{ color: MUTE, fontWeight: 400, fontSize: 12.5 }}>({abcSubs.length})</span>
                <button onClick={loadAbcSubs} style={{ ...btnGhost, padding: "3px 9px", fontSize: 11, marginLeft: 8 }}>새로고침</button>
              </div>
              {abcSubsLoading && <div style={{ fontSize: 12.5, color: MUTE, padding: "6px 2px" }}>불러오는 중...</div>}
              <div style={{ display: "grid", gap: 10 }}>
                {abcSubs.map((sub) => {
                  const r = sub.record || {};
                  return (
                    <div key={sub.sid} style={{ background: "#fff", borderRadius: 12, padding: 14, border: `1.5px solid ${PKL}`, boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
                      <div style={{ fontSize: 11.5, color: MUTE, marginBottom: 8 }}>
                        작성자 <b style={{ color: INK }}>{sub.writer || "외부"}</b>
                        {r.when ? ` · ${r.when}` : ""}
                        {sub.submittedAt ? ` · 제출 ${String(sub.submittedAt).slice(0, 10)}` : ""}
                        {r.count ? ` · ${r.count}회` : ""}{r.severity ? ` · ${r.severity}` : ""}
                      </div>
                      <div style={{ display: "grid", gap: 4, fontSize: 12.5, lineHeight: 1.6 }}>
                        {r.antecedent ? <div><b style={{ color: PKD }}>A</b> {r.antecedent}</div> : null}
                        {r.behavior ? <div><b style={{ color: PKD }}>B</b> {r.behavior}</div> : null}
                        {r.consequence ? <div><b style={{ color: PKD }}>C</b> {r.consequence}</div> : null}
                      </div>
                      {!readOnly && <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                        <button onClick={() => dismissAbc(sub)} disabled={abcImporting === sub.sid} style={{ ...btnGhost, flex: 1, fontSize: 12.5 }}>삭제</button>
                        <button onClick={() => importAbc(sub)} disabled={abcImporting === sub.sid} style={{ ...btnPrimary, flex: 2, fontSize: 12.5, opacity: abcImporting === sub.sid ? 0.6 : 1 }}>
                          {abcImporting === sub.sid ? "반영 중..." : "이 기록에 반영하기"}
                        </button>
                      </div>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {records.length === 0 && !showForm && (
            <div style={{ textAlign: "center", padding: "40px 20px", color: MUTE, background: "#fff", borderRadius: 16 }}>
              아직 기록이 없어요.{!readOnly && <><br /><span style={{ fontSize: 13 }}>+ 기록 추가로 도전행동을 관찰 기록해 보세요.</span></>}
            </div>
          )}

          <div style={{ display: "grid", gap: 10 }}>
            {records.map((r) => <RecordCard key={r.id} r={r} readOnly={readOnly} onRemove={() => onRemoveRecord(r.id)} onEdit={(rec) => onUpdateRecord && onUpdateRecord(r.id, rec)} />)}
          </div>
        </>
      )}

      {section === "assess" && (
        <AssessmentSection
          c={c}
          assessments={assessments}
          onStart={(scaleId) => setRunningScale(scaleId)}
          onRemove={onRemoveAssessment}
          onImport={onAddAssessment}
          onEdit={(a) => setEditAsmt(a)}
          readOnly={readOnly}
        />
      )}

      {section === "bip" && (
        <BIPSection c={c} assessments={assessments} onUpdateCase={onUpdateCase} readOnly={readOnly} isAdmin={isAdmin} initialFunc={initialFunc} />
      )}
    </div>
  );
}

function SectionBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      flex: 1, padding: "11px 8px", borderRadius: 11, border: "none", cursor: "pointer",
      fontWeight: 700, fontSize: 13.5,
      background: active ? PKD : "#fff", color: active ? "#fff" : MUTE,
      boxShadow: active ? "0 3px 10px rgba(212,114,138,0.3)" : "0 1px 4px rgba(0,0,0,0.04)",
    }}>{children}</button>
  );
}

function StatBox({ label, value, unit, color = PKD }) {
  return (
    <div style={{ background: "#fff", borderRadius: 12, padding: "12px 8px", textAlign: "center", boxShadow: "0 2px 8px rgba(212,114,138,0.05)" }}>
      <div style={{ fontSize: 11, color: MUTE, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color }}>{value}<span style={{ fontSize: 11, fontWeight: 400, color: MUTE }}> {unit}</span></div>
    </div>
  );
}

// ── 기록 입력 폼 ────────────────────────────────
function RecordForm({ onSave, initial, onCancel }) {
  const init = initial || {};
  const [datetime, setDatetime] = useState(initial ? (init.datetime || "") : nowLocal()); // 새 기록은 지금 시각으로 미리 채움
  const [antecedent, setAntecedent] = useState(init.antecedent || "");
  const [behavior, setBehavior] = useState(init.behavior || "");
  const [consequence, setConsequence] = useState(init.consequence || "");
  const [count, setCount] = useState(String(init.count || "1"));
  const [severity, setSeverity] = useState(init.severity || "");
  const [err, setErr] = useState("");
  const [photoState, setPhotoState] = useState("idle"); // idle | reading | error
  const [photoMsg, setPhotoMsg] = useState("");
  const fileRef = React.useRef(null);

  const onPhoto = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (fileRef.current) fileRef.current.value = ""; // 같은 파일 재선택 허용
    if (!file) return;
    setPhotoState("reading"); setPhotoMsg(""); setErr("");
    try {
      const r = await readAbcPhoto(file);
      if (r.when) setDatetime(r.when);
      if (r.antecedent) setAntecedent(r.antecedent);
      if (r.behavior) setBehavior(r.behavior);
      if (r.consequence) setConsequence(r.consequence);
      setPhotoState("idle");
      setPhotoMsg("사진에서 내용을 불러왔어요. 확인 후 수정·저장해 주세요.");
    } catch (ex) {
      setPhotoState("error");
      setPhotoMsg(ex.message || "사진 인식에 실패했어요.");
    }
  };

  const save = () => {
    if (!behavior.trim()) return setErr("행동(B)은 꼭 입력해 주세요.");
    const n = Math.max(1, Math.floor(Number(count) || 1)); // 0이나 빈칸은 1회로
    onSave({
      datetime, antecedent: antecedent.trim(), behavior: behavior.trim(),
      consequence: consequence.trim(), count: String(n), severity,
    });
  };

  return (
    <div style={{ background: "#fff", borderRadius: 16, padding: 20, marginBottom: 16, boxShadow: "0 4px 20px rgba(212,114,138,0.1)", border: `1.5px solid ${PKL}` }}>
      <div style={{ fontWeight: 700, marginBottom: 14, color: PKD }}>{initial ? "도전행동 기록 고치기" : "새 도전행동 기록"}</div>

      <div style={{ marginBottom: 14 }}>
        <input ref={fileRef} type="file" accept="image/*,application/pdf" onChange={onPhoto} style={{ display: "none" }} />
        <button onClick={() => fileRef.current && fileRef.current.click()} disabled={photoState === "reading"}
          style={{ ...btnGhost, width: "100%", justifyContent: "center", padding: "10px", fontSize: 13, opacity: photoState === "reading" ? 0.6 : 1 }}>
          {photoState === "reading" ? "사진 읽는 중..." : "📷 사진으로 채우기 (손글씨·메모 인식)"}
        </button>
        {photoMsg ? (
          <div style={{ fontSize: 11.5, marginTop: 6, lineHeight: 1.5, color: photoState === "error" ? "#D85A5A" : "#5C9A72" }}>{photoMsg}</div>
        ) : null}
      </div>

      <Field label="날짜 / 시간" value={datetime} onChange={setDatetime} placeholder="예: 5월 23일 3:00" />

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>선행사건 (A) — 행동 직전에 무슨 일이?</div>
        <textarea value={antecedent} onChange={(e) => setAntecedent(e.target.value)} placeholder="예: 수학 학습지를 꺼냄" style={{ ...inputStyle, minHeight: 44, resize: "vertical", fontFamily: "inherit" }} />
      </div>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: PKD, marginBottom: 5, fontWeight: 700 }}>행동 (B) — 관찰된 도전행동 *</div>
        <textarea value={behavior} onChange={(e) => setBehavior(e.target.value)} placeholder="예: 학습지를 찢음" style={{ ...inputStyle, minHeight: 44, resize: "vertical", fontFamily: "inherit", borderColor: PK }} />
      </div>

      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>후속결과 (C) — 행동 직후에 무슨 일이?</div>
        <textarea value={consequence} onChange={(e) => setConsequence(e.target.value)} placeholder="예: 타임아웃 시킴" style={{ ...inputStyle, minHeight: 44, resize: "vertical", fontFamily: "inherit" }} />
      </div>

      <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div style={{ flex: "0 0 90px" }}>
          <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>발생 횟수</div>
          <input type="number" min="1" value={count} onChange={(e) => setCount(e.target.value)} style={inputStyle} />
        </div>
        <div style={{ flex: "1 1 200px" }}>
          <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>강도 (심각도)</div>
          <div style={{ display: "flex", gap: 6 }}>
            {SEVERITY.map((s) => (
              <button key={s.v} onClick={() => setSeverity(severity === s.v ? "" : s.v)} title={s.desc}
                style={{ flex: 1, padding: "9px 4px", borderRadius: 9, cursor: "pointer", fontSize: 12.5, fontWeight: 700,
                  border: `1.5px solid ${severity === s.v ? s.color : PKL}`,
                  background: severity === s.v ? s.color : "#fff",
                  color: severity === s.v ? "#fff" : MUTE }}>
                {s.label}
              </button>
            ))}
          </div>
          {/* 강도 기준을 화면에 보이게 (아이패드·휴대폰은 마우스 올리기 설명이 안 보임) */}
          <div style={{ fontSize: 10.5, color: MUTE, marginTop: 5, lineHeight: 1.5 }}>
            {severity ? `${severity}: ${(SEVERITY.find((x) => x.v === severity) || {}).desc || ""}` : SEVERITY.map((x) => `${x.label}: ${x.desc}`).join(" · ")}
          </div>
        </div>
      </div>

      {err && <div style={{ color: PKD, fontSize: 12, marginBottom: 8 }}>{err}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        {onCancel && <button onClick={onCancel} style={{ ...btnGhost, flex: 1 }}>취소</button>}
        <button onClick={save} style={{ ...btnPrimary, flex: 2, width: onCancel ? undefined : "100%" }}>{initial ? "고친 내용 저장" : "기록 저장"}</button>
      </div>
    </div>
  );
}

// ── 기록 카드 ───────────────────────────────────
function RecordCard({ r, onRemove, onEdit, readOnly = false }) {
  const sev = SEVERITY.find((s) => s.v === r.severity);
  const [editing, setEditing] = useState(false);
  if (editing) {
    return <RecordForm initial={r} onCancel={() => setEditing(false)} onSave={(rec) => { onEdit && onEdit(rec); setEditing(false); }} />;
  }
  const askRemove = () => {
    if (window.confirm("이 기록을 삭제할까요?\n" + (r.behavior ? "(" + String(r.behavior).slice(0, 30) + ")\n" : "") + "삭제하면 되돌릴 수 없습니다.")) onRemove();
  };
  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <div style={{ fontSize: 12, color: MUTE }}>🕐 {r.datetime || "시간 미기록"}</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {sev && <span style={{ fontSize: 11, fontWeight: 700, color: "#fff", background: sev.color, padding: "2px 8px", borderRadius: 12 }}>{sev.label}</span>}
          <span style={{ fontSize: 11, fontWeight: 700, color: PKD, background: PKL, padding: "2px 8px", borderRadius: 12 }}>{r.count || 1}회</span>
          {!readOnly && onEdit && <button onClick={() => setEditing(true)} style={{ fontSize: 11.5, color: PKD, background: "none", border: "none", cursor: "pointer", padding: "4px 6px", fontWeight: 600 }}>고치기</button>}
          {!readOnly && <button onClick={askRemove} style={{ fontSize: 11.5, color: MUTE, background: "none", border: "none", cursor: "pointer", padding: "4px 6px" }}>삭제</button>}
        </div>
      </div>
      <div style={{ display: "grid", gap: 6 }}>
        <AbcRow tag="A" label="선행사건" text={r.antecedent} color="#8AA9D6" />
        <AbcRow tag="B" label="행동" text={r.behavior} color={PKD} bold />
        <AbcRow tag="C" label="후속결과" text={r.consequence} color="#7FB77E" />
      </div>
    </div>
  );
}

function AbcRow({ tag, label, text, color, bold }) {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
      <span style={{ flexShrink: 0, width: 22, height: 22, borderRadius: 6, background: color, color: "#fff", fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{tag}</span>
      <div style={{ flex: 1 }}>
        <span style={{ fontSize: 11, color: MUTE }}>{label}</span>
        <div style={{ fontSize: 13.5, fontWeight: bold ? 700 : 400, color: text ? INK : MUTE }}>{text || "—"}</div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════
//  간접평가 섹션 (목록 + 시작)
// ══════════════════════════════════════════════
function AssessmentSection({ c, assessments, onStart, onRemove, onImport, onEdit, readOnly = false }) {
  const [linkScale, setLinkScale] = useState(null); // 링크 만들 척도
  const [subs, setSubs] = useState([]);             // 받은 외부 제출
  const [subsLoading, setSubsLoading] = useState(false);
  const [importing, setImporting] = useState(null); // 반영 중인 sid

  const loadSubs = React.useCallback(async () => {
    setSubsLoading(true);
    const list = await listExternalSubmissions(c.id);
    // ABC 제출은 기록 탭에서 처리하므로 평가 탭에서는 척도 설문만
    const scaleOnly = (list || []).filter((s) => s.scaleId !== "ABC");
    // 최신순
    scaleOnly.sort((a, b) => String(b.submittedAt).localeCompare(String(a.submittedAt)));
    setSubs(scaleOnly);
    setSubsLoading(false);
  }, [c.id]);

  useEffect(() => { loadSubs(); }, [loadSubs]);

  // 받은 설문 1건 → 채점해서 평가 결과로 반영 + 원본 삭제
  const importSub = async (sub) => {
    setImporting(sub.sid);
    const scored = scoreAssessment(sub.scaleId, sub.answers);
    onImport({
      scaleId: sub.scaleId,
      date: today(),
      answers: sub.answers,
      results: scored.results,
      sorted: scored.sorted,
      top: scored.top,
      writer: sub.writer,
      source: "external",
      preInfo: sub.preInfo,
    });
    await deleteExternalSubmission(c.id, sub.sid);
    setSubs((prev) => prev.filter((x) => x.sid !== sub.sid));
    setImporting(null);
  };

  const dismissSub = async (sub) => {
    if (!window.confirm("받은 설문을 삭제할까요?\n작성자: " + (sub.writer || "미기재") + "\n삭제하면 되돌릴 수 없습니다.")) return;
    await deleteExternalSubmission(c.id, sub.sid);
    setSubs((prev) => prev.filter((x) => x.sid !== sub.sid));
  };

  return (
    <div>
      {/* 척도 시작 버튼 */}
      {!readOnly && <>
      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>새 평가 시작</div>
      <div style={{ display: "grid", gap: 10, marginBottom: 16 }}>
        {SCALE_LIST.map((s) => (
          <div key={s.id} style={{ background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 16, color: PKD }}>{s.name}</div>
                <div style={{ fontSize: 12, color: MUTE, marginTop: 2 }}>{s.fullName}</div>
                <div style={{ fontSize: 11, color: MUTE, marginTop: 4 }}>
                  {s.items.length}문항 · {Object.keys(s.functions).length}기능 판정
                </div>
              </div>
              <button onClick={() => onStart(s.id)} style={btnPrimary}>시작 ›</button>
            </div>
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${PKL}`, display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 11, color: MUTE, flex: 1 }}>👨‍👩‍👧 외부 교사·부모가 직접 작성하게 하려면</span>
              <button onClick={() => setLinkScale(linkScale === s.id ? null : s.id)} style={{ ...btnGhost, padding: "6px 12px", fontSize: 12 }}>
                🔗 작성 링크
              </button>
            </div>
            {linkScale === s.id && <ExternalLinkBox scale={s} c={c} />}
          </div>
        ))}
      </div>
      </>}

      {/* 받은 설문 (외부 제출) */}
      {(subsLoading || subs.length > 0) && (
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>
            📩 받은 설문 <span style={{ color: MUTE, fontWeight: 400, fontSize: 13 }}>({subs.length})</span>
            <button onClick={loadSubs} style={{ ...btnGhost, padding: "4px 10px", fontSize: 11, marginLeft: 8 }}>새로고침</button>
          </div>
          {subsLoading && <div style={{ fontSize: 12.5, color: MUTE, padding: "8px 2px" }}>불러오는 중...</div>}
          <div style={{ display: "grid", gap: 10 }}>
            {subs.map((sub) => {
              const sc = SCALES[sub.scaleId];
              return (
                <div key={sub.sid} style={{ background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", border: `1.5px solid ${PKL}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: 15, color: PKD }}>{sc ? sc.name : sub.scaleId}</div>
                      <div style={{ fontSize: 12, color: INK, marginTop: 3 }}>작성자: <b>{sub.writer || "미기재"}</b></div>
                      <div style={{ fontSize: 11, color: MUTE, marginTop: 2 }}>제출 {sub.submittedAt ? String(sub.submittedAt).slice(0, 10) : ""}</div>
                    </div>
                  </div>
                  {!readOnly && <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                    <button onClick={() => dismissSub(sub)} disabled={importing === sub.sid} style={{ ...btnGhost, flex: 1 }}>삭제</button>
                    <button onClick={() => importSub(sub)} disabled={importing === sub.sid} style={{ ...btnPrimary, flex: 2, opacity: importing === sub.sid ? 0.6 : 1 }}>
                      {importing === sub.sid ? "반영 중..." : "결과로 반영하기"}
                    </button>
                  </div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 완료된 평가 결과 */}
      <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 12 }}>완료된 평가 <span style={{ color: MUTE, fontWeight: 400, fontSize: 13 }}>({assessments.length})</span></div>
      {assessments.length === 0 && (
        <div style={{ textAlign: "center", padding: "36px 20px", color: MUTE, background: "#fff", borderRadius: 16 }}>
          아직 완료된 평가가 없어요.{!readOnly && <><br /><span style={{ fontSize: 13 }}>위에서 척도를 골라 평가를 시작해 보세요.</span></>}
        </div>
      )}
      <div style={{ display: "grid", gap: 10 }}>
        {assessments.map((a) => <AssessmentResultCard key={a.id} a={a} readOnly={readOnly} onRemove={() => onRemove(a.id)} onEdit={a.answers ? () => onEdit && onEdit(a) : null} />)}
      </div>
    </div>
  );
}

// ── FAST 앞부분(preInfo) 입력 필드 렌더러 (센터·외부 공용) ──
function PreInfoFields({ fields, values, onChange }) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {fields.map((fld) => {
        const val = values[fld.key];
        if (fld.type === "checkbox") {
          const arr = Array.isArray(val) ? val : [];
          const toggle = (opt) => {
            const next = arr.includes(opt) ? arr.filter((x) => x !== opt) : [...arr, opt];
            onChange(fld.key, next);
          };
          return (
            <div key={fld.key} style={{ background: "#fff", borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 8 }}>{fld.label}</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {fld.options.map((opt) => {
                  const sel = arr.includes(opt);
                  return (
                    <button key={opt} onClick={() => toggle(opt)}
                      style={{ padding: "7px 12px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontWeight: sel ? 700 : 400,
                        border: sel ? `1.5px solid ${PKD}` : "1.5px solid #eadfe2",
                        background: sel ? PKL : "#fff", color: sel ? PKD : INK }}>
                      {sel ? "✓ " : ""}{opt}
                    </button>
                  );
                })}
              </div>
              {fld.hint ? <div style={{ fontSize: 11, color: MUTE, marginTop: 8, lineHeight: 1.5 }}>{fld.hint}</div> : null}
            </div>
          );
        }
        if (fld.type === "radio") {
          return (
            <div key={fld.key} style={{ background: "#fff", borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 8 }}>{fld.label}</div>
              <div style={{ display: "grid", gap: 6 }}>
                {fld.options.map((opt) => {
                  const sel = val === opt;
                  return (
                    <button key={opt} onClick={() => onChange(fld.key, opt)}
                      style={{ textAlign: "left", padding: "8px 12px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontWeight: sel ? 700 : 400,
                        border: sel ? `1.5px solid ${PKD}` : "1.5px solid #eadfe2",
                        background: sel ? PKL : "#fff", color: sel ? PKD : INK }}>
                      {sel ? "● " : "○ "}{opt}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        }
        if (fld.type === "textarea") {
          return (
            <div key={fld.key} style={{ background: "#fff", borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 8 }}>{fld.label}</div>
              <textarea value={val || ""} onChange={(e) => onChange(fld.key, e.target.value)}
                placeholder={fld.placeholder || ""} rows={2}
                style={{ ...inputStyle, resize: "vertical", minHeight: 48, fontFamily: "inherit" }} />
            </div>
          );
        }
        // text (default)
        return (
          <div key={fld.key} style={{ background: "#fff", borderRadius: 12, padding: "12px 14px", boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 8 }}>{fld.label}</div>
            <input value={val || ""} onChange={(e) => onChange(fld.key, e.target.value)}
              placeholder={fld.placeholder || ""} style={inputStyle} />
          </div>
        );
      })}
    </div>
  );
}

// ── ABC 외부 작성 페이지 (로그인 없이, 여러 건 반복 제출) ─────
function AbcFillPage({ info }) {
  const [writer, setWriter] = useState("");
  const [antecedent, setAntecedent] = useState("");
  const [behavior, setBehavior] = useState("");
  const [consequence, setConsequence] = useState("");
  const [when, setWhen] = useState("");
  const [count, setCount] = useState("1");     // 몇 번 했는지
  const [severity, setSeverity] = useState(""); // 얼마나 심했는지
  const [state, setState] = useState("form"); // form | saving | error
  const [errMsg, setErrMsg] = useState("");
  const [savedCount, setSavedCount] = useState(0);

  const pageWrap = { minHeight: "100vh", background: PKL, padding: 20, fontFamily: "'Pretendard', -apple-system, sans-serif" };

  if (!info) {
    return (
      <div style={{ ...pageWrap, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: 28, maxWidth: 380, textAlign: "center" }}>
          <div style={{ fontSize: 30, marginBottom: 10 }}>😕</div>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>링크가 올바르지 않아요</div>
          <div style={{ fontSize: 13, color: MUTE, lineHeight: 1.6 }}>링크가 손상되었거나 만료되었을 수 있어요. 보내주신 분께 새 링크를 요청해 주세요.</div>
        </div>
      </div>
    );
  }

  const submit = async () => {
    if (!writer.trim()) { setErrMsg("작성자 이름을 입력해 주세요."); return; }
    if (!behavior.trim()) { setErrMsg("행동(B) 내용을 입력해 주세요."); return; }
    setState("saving"); setErrMsg("");
    const res = await saveExternalSubmission(info.cid, {
      scaleId: "ABC", childName: info.cn, target: info.tg, writer: writer.trim(),
      record: {
        antecedent: antecedent.trim(),
        behavior: behavior.trim(),
        consequence: consequence.trim(),
        when: when.trim(),
        count: String(Math.max(1, Math.floor(Number(count) || 1))),
        severity,
      },
    });
    if (res) {
      setSavedCount((n) => n + 1);
      setAntecedent(""); setBehavior(""); setConsequence(""); setWhen(""); setCount("1"); setSeverity("");
      setState("form");
    } else {
      setState("error"); setErrMsg("제출에 실패했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.");
    }
  };

  const field = (label, val, setter, ph, rows = 2) => (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 6 }}>{label}</div>
      <textarea value={val} onChange={(e) => setter(e.target.value)} placeholder={ph} rows={rows}
        style={{ ...inputStyle, resize: "vertical", minHeight: rows * 22, fontFamily: "inherit" }} />
    </div>
  );

  return (
    <div style={pageWrap}>
      <div style={{ maxWidth: 480, margin: "0 auto" }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: "20px 18px", marginBottom: 14 }}>
          <div style={{ fontWeight: 800, fontSize: 18, color: PKD }}>{info.cn} 아동 · ABC 관찰 기록</div>
          <div style={{ fontSize: 12.5, color: MUTE, marginTop: 4, lineHeight: 1.6 }}>
            문제 상황이 있을 때마다 <b>선행–행동–후속</b>을 기록해 주세요. 한 건 제출 후에도 이 창에서 계속 이어서 기록할 수 있어요.
          </div>
          {info.tg ? <div style={{ fontSize: 12, color: INK, marginTop: 8, padding: "6px 10px", background: PKL, borderRadius: 8 }}>관찰 대상 행동: <b>{info.tg}</b></div> : null}
        </div>

        {savedCount > 0 && (
          <div style={{ background: "#EAF5EC", border: "1px solid #7FB77E", borderRadius: 12, padding: "10px 14px", marginBottom: 14, fontSize: 13, color: "#3A2C30" }}>
            ✅ 지금까지 <b>{savedCount}건</b> 제출됐어요. 계속 기록하셔도 됩니다.
          </div>
        )}

        <div style={{ background: "#fff", borderRadius: 16, padding: "18px 16px" }}>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 6 }}>작성자 이름</div>
            <input value={writer} onChange={(e) => setWriter(e.target.value)} placeholder="예: 김담임" style={inputStyle} />
          </div>
          {field("① 언제 (시간·상황)", when, setWhen, "예: 2교시 수학시간, 오전 10시경", 1)}
          {field("② 선행사건 A (행동 직전에 무슨 일이?)", antecedent, setAntecedent, "예: 어려운 문제를 풀라고 하자")}
          {field("③ 행동 B (관찰된 행동)", behavior, setBehavior, "예: 소리를 지르며 책상에 엎드림")}
          {field("④ 후속결과 C (행동 직후 어떻게 됐나?)", consequence, setConsequence, "예: 교사가 다가와 달래고 문제를 미룸")}

          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 6 }}>⑤ 몇 번 했나요?</div>
            <input type="number" min="1" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} style={{ ...inputStyle, maxWidth: 120 }} />
          </div>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: INK, marginBottom: 6 }}>⑥ 얼마나 심했나요? (선택)</div>
            <div style={{ display: "grid", gap: 6 }}>
              {SEVERITY.map((x) => (
                <button key={x.v} onClick={() => setSeverity(severity === x.v ? "" : x.v)}
                  style={{ textAlign: "left", padding: "9px 12px", borderRadius: 9, cursor: "pointer", fontSize: 13,
                    border: `1.5px solid ${severity === x.v ? x.color : PKL}`, background: severity === x.v ? x.color : "#fff",
                    color: severity === x.v ? "#fff" : INK, fontFamily: "inherit" }}>
                  <b>{x.label}</b> <span style={{ fontSize: 12, opacity: 0.85 }}>— {x.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {errMsg ? <div style={{ color: "#D85A5A", fontSize: 12.5, marginBottom: 10 }}>{errMsg}</div> : null}

          <button onClick={submit} disabled={state === "saving"}
            style={{ ...btnPrimary, width: "100%", padding: "12px", fontSize: 14, opacity: state === "saving" ? 0.6 : 1 }}>
            {state === "saving" ? "제출 중..." : "이 기록 제출하기"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── 외부 작성 페이지 (로그인 없이, 링크로 접속) ─────
function ExternalFillPage({ token }) {
  const info = React.useMemo(() => decodeFillToken(token), [token]);
  // ABC 링크는 별도 페이지로 분기 (훅 호출 전에 처리)
  if (info && info.sc === "ABC") return <AbcFillPage info={info} />;
  return <ScaleFillPage info={info} />;
}

// ── 척도(설문) 외부 작성 페이지 ─────
function ScaleFillPage({ info }) {
  const scale = info ? SCALES[info.sc] : null;
  // 이 케이스+척도 조합의 "이미 제출함" 표시 키 (기기별)
  const doneKey = info && info.cid ? `bip-scale-done::${info.cid}::${info.sc}` : null;
  const [answers, setAnswers] = useState(() => (scale ? scale.items.map(() => null) : []));
  const [preInfo, setPreInfo] = useState({}); // FAST 앞부분 응답 (해당 척도에 preInfo 있을 때만)
  const [writer, setWriter] = useState("");
  const [state, setState] = useState(() => {
    // 이 폰에서 이미 제출했으면 제출완료 화면으로 시작
    if (doneKey) {
      try { if (localStorage.getItem(doneKey)) return "done"; } catch (e) {}
    }
    return "form";
  }); // form | saving | done | error
  const [errMsg, setErrMsg] = useState("");
  const setPre = (k, v) => setPreInfo((prev) => ({ ...prev, [k]: v }));

  if (!info || !scale) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: PKL, padding: 20, fontFamily: "'Pretendard', -apple-system, sans-serif" }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: 28, maxWidth: 380, textAlign: "center" }}>
          <div style={{ fontSize: 30, marginBottom: 10 }}>😕</div>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>링크가 올바르지 않아요</div>
          <div style={{ fontSize: 13, color: MUTE, lineHeight: 1.6 }}>링크가 손상되었거나 만료되었을 수 있어요. 보내주신 분께 새 링크를 요청해 주세요.</div>
        </div>
      </div>
    );
  }

  const opts = SCALE_OPTIONS[scale.scale];
  const answeredCount = answers.filter((a) => a != null).length;

  const submit = async () => {
    if (!writer.trim()) { setErrMsg("작성자 이름을 입력해 주세요."); return; }
    setState("saving"); setErrMsg("");
    const res = await saveExternalSubmission(info.cid, {
      scaleId: info.sc, childName: info.cn, target: info.tg,
      writer: writer.trim(), answers,
      preInfo: (scale.preInfo && scale.preInfo.length) ? preInfo : undefined,
    });
    if (res) {
      // 이 폰에 "제출 완료" 기록 (다시 열면 제출완료 화면으로 시작)
      try { if (doneKey) localStorage.setItem(doneKey, String(Date.now())); } catch (e) {}
      setState("done");
    }
    else { setState("error"); setErrMsg("제출에 실패했어요. 인터넷 연결을 확인하고 다시 시도해 주세요."); }
  };

  if (state === "done") {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: PKL, padding: 20, fontFamily: "'Pretendard', -apple-system, sans-serif" }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: 32, maxWidth: 380, textAlign: "center" }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>✅</div>
          <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>제출 완료</div>
          <div style={{ fontSize: 13.5, color: MUTE, lineHeight: 1.6 }}>{info.cn} 아동의 {scale.name} 설문이 제출되었어요.<br />창을 닫으셔도 됩니다. 감사합니다 🙏</div>
          <div style={{ marginTop: 20 }}>
            <button
              onClick={() => {
                try { if (doneKey) localStorage.removeItem(doneKey); } catch (e) {}
                setAnswers(scale ? scale.items.map(() => null) : []);
                setPreInfo({});
                setWriter("");
                setState("form");
                if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              style={{ background: "none", border: `1px solid ${PKD}`, color: PKD, borderRadius: 9, padding: "10px 20px", fontSize: 13.5, fontFamily: "inherit", cursor: "pointer", fontWeight: 600 }}
            >
              다시 작성하기
            </button>
            <div style={{ fontSize: 11.5, color: MUTE, marginTop: 8 }}>다시 제출하면 새 답변으로 한 번 더 전달됩니다.</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: `linear-gradient(160deg, ${PKL} 0%, #fff 100%)`, fontFamily: "'Pretendard', -apple-system, sans-serif", padding: "20px 16px 60px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>
        <div style={{ background: "#fff", borderRadius: 16, padding: 22, marginBottom: 14, boxShadow: "0 4px 20px rgba(212,114,138,0.1)" }}>
          <div style={{ fontWeight: 800, fontSize: 19, color: PKD }}>{scale.name}</div>
          <div style={{ fontSize: 12.5, color: MUTE, marginTop: 3 }}>{scale.fullName}</div>
          <div style={{ marginTop: 12, padding: "12px 14px", background: PKL, borderRadius: 10, fontSize: 13, color: INK, lineHeight: 1.6 }}>
            <b>{info.cn}</b> 아동{info.tg ? <> · 목표행동: <b>{info.tg}</b></> : null}에 대해, 아래 문항을 읽고 평소 모습에 가장 가까운 것을 골라주세요.
          </div>
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>작성자 이름 <span style={{ color: PKD }}>*</span></div>
            <input value={writer} onChange={(e) => setWriter(e.target.value)} placeholder="예: 홍길동 (담임교사 / 어머니)" style={inputStyle} />
          </div>
        </div>

        {scale.preInfo && scale.preInfo.length ? (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: PKD, margin: "4px 2px 10px" }}>문제행동 정보</div>
            <PreInfoFields fields={scale.preInfo} values={preInfo} onChange={setPre} />
            <div style={{ fontSize: 13.5, fontWeight: 800, color: PKD, margin: "18px 2px 10px" }}>기능 평가 문항</div>
          </div>
        ) : null}

        <div style={{ display: "grid", gap: 10 }}>
          {scale.items.map((item, i) => (
            <div key={i} style={{ background: "#fff", borderRadius: 14, padding: "14px 16px", boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
              <div style={{ fontSize: 13.5, color: INK, lineHeight: 1.5, marginBottom: 10 }}>
                <span style={{ color: PKD, fontWeight: 700 }}>{i + 1}.</span> {item.q}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {opts.map((o) => {
                  const sel = answers[i] === o.v;
                  return (
                    <button key={o.v} onClick={() => setAnswers((prev) => { const n = [...prev]; n[i] = o.v; return n; })}
                      style={{ padding: "7px 12px", borderRadius: 9, fontSize: 12.5, cursor: "pointer", fontWeight: sel ? 700 : 400,
                        border: sel ? `1.5px solid ${PKD}` : "1.5px solid #eadfe2",
                        background: sel ? PKL : "#fff", color: sel ? PKD : INK }}>
                      {o.label}{o.hint ? <span style={{ fontSize: 10.5, color: MUTE, marginLeft: 3 }}>{o.hint}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {errMsg && <div style={{ color: PKD, fontSize: 12.5, marginTop: 12, textAlign: "center" }}>{errMsg}</div>}

        <div style={{ position: "sticky", bottom: 0, marginTop: 16, padding: "12px 0", background: "linear-gradient(0deg, #fff 70%, transparent)" }}>
          <div style={{ fontSize: 11.5, color: MUTE, textAlign: "center", marginBottom: 8 }}>{answeredCount} / {scale.items.length} 문항 응답</div>
          <button onClick={submit} disabled={state === "saving"} style={{ ...btnPrimary, width: "100%", opacity: state === "saving" ? 0.6 : 1 }}>
            {state === "saving" ? "제출 중..." : "제출하기"}
          </button>
          <div style={{ fontSize: 10.5, color: MUTE, textAlign: "center", marginTop: 10 }}>{COPYRIGHT}</div>
        </div>
      </div>
    </div>
  );
}

// ── 빈 양식 내려받기 (검단ABA 실제 양식, public/forms) ──────────
const FORM_FILES = {
  MAS: [{ label: "엑셀", file: "MAS.xlsx", name: "MAS_동기사정척도.xlsx" }, { label: "PDF", file: "MAS.pdf", name: "MAS_동기사정척도.pdf" }],
  FAST: [{ label: "PDF", file: "FAST.pdf", name: "FAST_문제행동기능평가.pdf" }],
  QABF: [{ label: "PDF", file: "QABF.pdf", name: "QABF_행동특성설문.pdf" }],
};
function FormDownloadBox({ scaleId }) {
  const files = FORM_FILES[scaleId];
  if (!files) return null;
  const base = (import.meta.env && import.meta.env.BASE_URL) || "/bip-maker/";
  return (
    <div style={{ background: "#fff", borderRadius: 12, padding: 14, marginBottom: 10, border: `1px solid ${PKL}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 18 }}>📄</span>
        <div style={{ flex: 1, minWidth: 140 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: PKD }}>빈 양식 내려받기 ({scaleId})</div>
          <div style={{ fontSize: 11, color: MUTE, marginTop: 2 }}>인쇄해서 쓰시고, 다 채운 뒤 아래에서 사진·PDF로 올리면 자동으로 입력돼요.</div>
        </div>
        {files.map((f) => (
          <a key={f.file} href={`${base}forms/${f.file}`} download={f.name} target="_blank" rel="noopener noreferrer"
            style={{ ...btnGhost, padding: "6px 12px", fontSize: 12, textDecoration: "none", display: "inline-block" }}>{f.label}</a>
        ))}
      </div>
    </div>
  );
}

// ── 외부 작성 링크 생성 박스 ────────────────────
function ExternalLinkBox({ scale, c }) {
  // 케이스 정보를 토큰에 담아 실제 작동하는 링크 생성
  const token = encodeFillToken({ cid: c.id, cn: givenNameOnly(c.name), tg: c.target || "", sc: scale.id }); // 링크에는 성을 뗀 이름만 (실명 노출 줄이기)
  const base = (typeof window !== "undefined" && window.location)
    ? `${window.location.origin}${window.location.pathname}`
    : "https://aba-geomdan.github.io/bip-maker/";
  const url = `${base}#/fill/${scale.id.toLowerCase()}/${token}`;


  return (
    <div style={{ marginTop: 10, padding: "12px 14px", background: "#FFF9FA", border: `1px dashed ${PK}`, borderRadius: 10 }}>
      <div style={{ fontSize: 12, color: INK, lineHeight: 1.6, marginBottom: 8 }}>
        이 링크를 외부 교사·부모에게 보내면, 앱 설치 없이 <b>{scale.name}</b> 설문을 직접 작성하고 제출할 수 있어요. 제출 결과는 이 케이스에 들어옵니다.
      </div>
      <LinkCopyRow url={url} title={`${scale.name} 설문 작성 링크`} />
      <div style={{ fontSize: 11, color: MUTE, marginTop: 8, lineHeight: 1.5 }}>
        📩 제출된 설문은 <b>평가 탭</b> 아래 <b>받은 설문</b>에서 확인하고 결과로 반영할 수 있어요.
      </div>
    </div>
  );
}

// ── ABC 외부 작성 링크 박스 (기록 탭용) ──────────
function AbcLinkBox({ c }) {
  const [open, setOpen] = useState(false);
  const token = encodeFillToken({ cid: c.id, cn: givenNameOnly(c.name), tg: c.target || "", sc: "ABC" }); // 링크에는 성을 뗀 이름만 (실명 노출 줄이기)
  const base = (typeof window !== "undefined" && window.location)
    ? `${window.location.origin}${window.location.pathname}`
    : "https://aba-geomdan.github.io/bip-maker/";
  const url = `${base}#/fill/abc/${token}`;


  return (
    <div style={{ marginBottom: 12 }}>
      <button onClick={() => setOpen((v) => !v)} style={{ ...btnGhost, width: "100%", justifyContent: "center", padding: "10px 12px", fontSize: 13 }}>
        {open ? "▲ 외부 작성 링크 닫기" : "🔗 외부 교사에게 ABC 기록 링크 보내기"}
      </button>
      {open && (
        <div style={{ marginTop: 10, padding: "12px 14px", background: "#FFF9FA", border: `1px dashed ${PK}`, borderRadius: 10 }}>
          <div style={{ fontSize: 12, color: INK, lineHeight: 1.6, marginBottom: 8 }}>
            이 링크를 외부 교사·부모에게 보내면, 앱 설치 없이 <b>{c.name}</b> 아동의 ABC(선행–행동–후속)를 직접 기록·제출할 수 있어요. <b>같은 링크를 계속 열어</b> 사건이 생길 때마다 한 건씩 제출하면 됩니다.
          </div>
          <LinkCopyRow url={url} title="ABC 관찰 기록 링크" />
          <div style={{ fontSize: 11, color: MUTE, marginTop: 8, lineHeight: 1.5 }}>
            📩 제출된 기록은 아래 <b>받은 ABC 기록</b>에서 확인하고 이 케이스에 반영할 수 있어요.
          </div>
        </div>
      )}
    </div>
  );
}

// ── 완료된 평가 결과 카드 ────────────────────────
function AssessmentResultCard({ a, onRemove, onEdit, readOnly = false }) {
  const askRemove = () => {
    const nm = (SCALES[a.scaleId] && SCALES[a.scaleId].name) || "평가";
    if (window.confirm(`${nm} 평가 결과(${a.date || ""})를 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`)) onRemove();
  };
  const [open, setOpen] = useState(false);
  const [preOpen, setPreOpen] = useState(false);
  const scale = SCALES[a.scaleId];
  const maxSum = Math.max(...a.results.map((r) => r.sum), 1);
  // preInfo 중 값이 채워진 항목만 (라벨-값 쌍)
  const preRows = (scale.preInfo && a.preInfo)
    ? scale.preInfo
        .map((f) => {
          const v = a.preInfo[f.key];
          const text = Array.isArray(v) ? v.join(", ") : v;
          return text && String(text).trim() ? { label: f.label, text: String(text) } : null;
        })
        .filter(Boolean)
    : [];

  return (
    <div style={{ background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <span style={{ fontWeight: 800, fontSize: 15, color: PKD }}>{scale.name}</span>
          <span style={{ fontSize: 11, color: MUTE, marginLeft: 8 }}>{a.date}{(a.by || a.writer) ? ` · ${a.by || a.writer}` : ""}{a.editedAt ? ` · ${a.editedAt} 응답 수정` : ""}</span>
        </div>
        {!readOnly && (
          <div style={{ display: "flex", gap: 4 }}>
            {onEdit && <button onClick={onEdit} style={{ fontSize: 11.5, color: PKD, background: "none", border: "none", cursor: "pointer", fontWeight: 600, padding: "4px 6px" }}>응답 고치기</button>}
            <button onClick={askRemove} style={{ fontSize: 11.5, color: MUTE, background: "none", border: "none", cursor: "pointer", padding: "4px 6px" }}>삭제</button>
          </div>
        )}
      </div>

      {/* 주요 기능 강조 */}
      <div style={{ marginTop: 10, padding: "10px 14px", background: PKL, borderRadius: 10 }}>
        <span style={{ fontSize: 12, color: MUTE }}>추정 주요 기능 </span>
        <span style={{ fontSize: 15, fontWeight: 800, color: asmtTopInfo(a).zero ? MUTE : PKD }}>{asmtTopInfo(a).label}</span>
        <span style={{ fontSize: 12, color: MUTE }}> ({asmtTopInfo(a).note})</span>
        {asmtTopInfo(a).zero && <div style={{ fontSize: 11.5, color: "#8A6D3B", marginTop: 4 }}>응답이 비어 있거나 모두 0점이어서 기능 판정과 중재안 종합에서 제외됩니다.</div>}
      </div>

      <button onClick={() => setOpen((v) => !v)} style={{ marginTop: 10, fontSize: 12.5, color: PKD, background: "none", border: "none", cursor: "pointer", fontWeight: 600 }}>
        {open ? "▲ 기능별 점수 접기" : "▼ 기능별 점수 보기"}
      </button>

      {open && (
        <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
          {a.sorted.map((r, i) => (
            <div key={r.f}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 3 }}>
                <span style={{ fontWeight: rankLabel(a.sorted, r).top ? 700 : 400, color: rankLabel(a.sorted, r).top ? PKD : INK }}>
                  {rankLabel(a.sorted, r).text}{r.name}
                </span>
                <span style={{ color: MUTE }}>합계 {r.sum} · 평균 {r.avg.toFixed(1)}</span>
              </div>
              <div style={{ height: 8, background: PKL, borderRadius: 4, overflow: "hidden" }}>
                <div style={{ width: `${(r.sum / maxSum) * 100}%`, height: "100%", background: i === 0 ? PKD : PK, borderRadius: 4 }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {preRows.length > 0 && (
        <>
          <button onClick={() => setPreOpen((v) => !v)} style={{ marginTop: 10, fontSize: 12.5, color: PKD, background: "none", border: "none", cursor: "pointer", fontWeight: 600 }}>
            {preOpen ? "▲ 문제행동 정보 접기" : "▼ 문제행동 정보 보기"}
          </button>
          {preOpen && (
            <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
              {preRows.map((row, i) => (
                <div key={i} style={{ background: PKL, borderRadius: 8, padding: "8px 12px" }}>
                  <div style={{ fontSize: 11, color: MUTE, marginBottom: 2 }}>{row.label}</div>
                  <div style={{ fontSize: 12.5, color: INK, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{row.text}</div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════
//  평가 진행 (문항 응답 → 채점)
// ══════════════════════════════════════════════
function AssessmentRunner({ scaleId, caseId, childName, target, initialAnswers, initialPreInfo, initialDate, initialBy = "", isEdit = false, onCancel, onComplete }) {
  const scale = SCALES[scaleId];
  const opts = SCALE_OPTIONS[scale.scale];
  // 진행 중인 응답은 이 기기에 임시 보관 (실수로 나가거나 화면이 새로 고쳐져도 이어서 할 수 있게)
  const draftKey = !isEdit && caseId ? `bip-asmt-draft:${caseId}:${scaleId}` : null;
  const readDraft = () => {
    if (!draftKey) return null;
    try { const d = JSON.parse(localStorage.getItem(draftKey) || "null"); return d && Array.isArray(d.answers) && d.answers.length === scale.items.length ? d : null; } catch (e) { return null; }
  };
  const [draft0] = useState(readDraft);
  const [answers, setAnswers] = useState(() => {
    if (initialAnswers && initialAnswers.length === scale.items.length) return [...initialAnswers];
    return scale.items.map(() => null);
  });
  const [preInfo, setPreInfo] = useState(() => (initialPreInfo ? { ...initialPreInfo } : {})); // FAST 앞부분(해당 척도만)
  const _hasPre = (pi) => Object.values(pi || {}).some((v) => Array.isArray(v) ? v.length > 0 : (v != null && String(v).trim() !== ""));
  const [draftOffer, setDraftOffer] = useState(() => !!(draft0 && (draft0.answers.some((x) => x != null && x !== "") || _hasPre(draft0.preInfo))));
  useEffect(() => {
    if (!draftKey || draftOffer) return;
    const has = answers.some((x) => x != null && x !== "") || _hasPre(preInfo);
    try {
      if (has) localStorage.setItem(draftKey, JSON.stringify({ answers, preInfo, at: Date.now() }));
    } catch (e) {}
  }, [answers, preInfo, draftKey, draftOffer]);
  const clearDraft = () => { try { if (draftKey) localStorage.removeItem(draftKey); } catch (e) {} };
  const hasAnyAnswer = answers.some((x) => x != null && x !== "") || _hasPre(preInfo);
  const changedFromInitial = isEdit
    ? (JSON.stringify(answers) !== JSON.stringify(initialAnswers || []) || JSON.stringify(preInfo || {}) !== JSON.stringify(initialPreInfo || {}))
    : hasAnyAnswer;
  const leave = () => {
    // 하다 만 응답 안내가 떠 있는 동안 나가면, 남아 있던 응답은 지우지 않고 그대로 둔다
    if (draftOffer) { onCancel(); return; }
    if (changedFromInitial && !window.confirm(isEdit ? "고친 응답을 저장하지 않고 나갈까요?" : "지금까지 답한 내용을 저장하지 않고 나갈까요?\n(나가면 이 기기에 임시 보관된 응답도 지워집니다)")) return;
    clearDraft();
    onCancel();
  };
  const [showResult, setShowResult] = useState(false);
  // 누가 답했는지·언제 실시했는지 (지난주 종이 설문을 오늘 입력해도 실시일을 맞게 남기도록)
  const [respondent, setRespondent] = useState(initialBy || "");
  const [doneDate, setDoneDate] = useState(initialDate || today());
  const [ocrState, setOcrState] = useState("idle"); // idle | loading | done | error
  const [ocrMsg, setOcrMsg] = useState("");
  const setPre = (k, v) => { if (draftOffer) return; setPreInfo((prev) => ({ ...prev, [k]: v })); }; // 이어서/새로 고르기 전에는 입력 막음

  const answered = answers.filter((a) => a != null && a !== "").length;
  const allDone = answered === scale.items.length;

  const setAnswer = (i, v) => { if (draftOffer) return; setAnswers((prev) => { const n = [...prev]; n[i] = v; return n; }); };

  const finish = () => setShowResult(true);

  const result = showResult ? scoreAssessment(scaleId, answers) : null;

  // 종이 설문 사진/PDF → AI가 읽어서 16문항 + 앞부분 정보를 한 번에 자동 채움
  const onPhoto = async (file) => {
    if (!file || draftOffer) return;
    const hasPre = !!(scale.preInfo && scale.preInfo.length);
    setOcrState("loading"); setOcrMsg("사진을 읽는 중이에요...");
    try {
      // 1) 16문항 응답 채우기
      const filled = await readAssessmentPhoto(scaleId, file);
      let qCnt = 0;
      setAnswers((prev) => {
        const n = [...prev];
        filled.forEach((v, i) => { if (v != null && i < n.length) { n[i] = v; qCnt++; } });
        return n;
      });

      // 2) 앞부분 서술 정보 채우기 (해당 척도만; 실패해도 문항 결과는 유지)
      let preCnt = 0;
      if (hasPre) {
        setOcrMsg("앞부분 정보도 읽는 중이에요...");
        try {
          const info = await readFastPrePhoto(file);
          const merged = {};
          Object.entries(info).forEach(([k, v]) => {
            if (v == null) return;
            if (Array.isArray(v)) { if (v.length) { merged[k] = v; preCnt++; } }
            else if (String(v).trim()) { merged[k] = v; preCnt++; }
          });
          if (preCnt > 0) setPreInfo((prev) => ({ ...(prev || {}), ...merged }));
        } catch (_) { /* 앞부분 실패는 무시하고 문항 결과만 살림 */ }
      }

      const preMsg = hasPre ? ` · 앞부분 정보 ${preCnt}개` : "";
      setOcrMsg(`✓ ${qCnt}개 문항${preMsg}을(를) 자동으로 채웠어요. 빈 곳이나 틀린 곳은 직접 확인·수정해 주세요.`);
      setOcrState("done");
    } catch (e) {
      setOcrMsg(e.message || "사진 인식에 실패했어요. 직접 입력해 주세요.");
      setOcrState("error");
    }
  };

  // FAST 앞부분(서술형 정보) 사진 → preInfo 자동 채움
  const onPrePhoto = async (file) => {
    if (!file) return;
    setOcrState("loading"); setOcrMsg("앞부분 정보 사진을 읽는 중이에요...");
    try {
      const info = await readFastPrePhoto(file);
      setPre((prev) => {
        const next = { ...(prev || {}) };
        let cnt = 0;
        Object.entries(info).forEach(([k, v]) => {
          if (v == null) return;
          if (Array.isArray(v)) { if (v.length) { next[k] = v; cnt++; } }
          else if (String(v).trim()) { next[k] = v; cnt++; }
        });
        setOcrMsg(`✓ 앞부분 정보 ${cnt}개 항목을 자동으로 채웠어요. 틀린 곳은 직접 확인·수정해 주세요.`);
        return next;
      });
      setOcrState("done");
    } catch (e) {
      setOcrMsg(e.message || "앞부분 사진 인식에 실패했어요. 직접 입력해 주세요.");
      setOcrState("error");
    }
  };

  if (showResult && result) {
    const maxSum = Math.max(...result.results.map((r) => r.sum), 1);
    return (
      <div>
        <button onClick={() => setShowResult(false)} style={{ background: "none", border: "none", color: PKD, fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "16px 0 10px" }}>‹ 응답 다시 보기</button>
        <div style={{ background: "#fff", borderRadius: 16, padding: 24, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", textAlign: "center", marginBottom: 16 }}>
          <div style={{ fontSize: 30, marginBottom: 6 }}>✅</div>
          <div style={{ fontWeight: 800, fontSize: 18 }}>{scale.name} 평가 완료</div>
          <div style={{ fontSize: 13, color: MUTE, marginTop: 4 }}>{childName} · {target}</div>
          <div style={{ marginTop: 16, padding: "14px 16px", background: PKL, borderRadius: 12 }}>
            <div style={{ fontSize: 12, color: MUTE }}>추정 주요 기능</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: asmtTopInfo(result).zero ? MUTE : PKD, marginTop: 2 }}>{asmtTopInfo(result).label}</div>
            <div style={{ fontSize: 12, color: MUTE, marginTop: 2 }}>
              {asmtTopInfo(result).zero || asmtTopInfo(result).tie ? asmtTopInfo(result).note : `합계 ${result.top.sum}점 · 평균 ${result.top.avg.toFixed(1)}`}
            </div>
            {asmtTopInfo(result).zero && <div style={{ fontSize: 11.5, color: "#8A6D3B", marginTop: 6 }}>모든 기능이 0점이어서 기능을 판정할 수 없습니다. 저장하면 기록은 남지만 중재안 종합에서는 제외됩니다.</div>}
          </div>
        </div>

        <div style={{ background: "#fff", borderRadius: 16, padding: 20, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", marginBottom: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 12 }}>기능별 점수</div>
          <div style={{ display: "grid", gap: 10 }}>
            {result.sorted.map((r, i) => (
              <div key={r.f}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 3 }}>
                  <span style={{ fontWeight: rankLabel(result.sorted, r).top ? 700 : 400, color: rankLabel(result.sorted, r).top ? PKD : INK }}>{rankLabel(result.sorted, r).text}{r.name}</span>
                  <span style={{ color: MUTE }}>합계 {r.sum} · 평균 {r.avg.toFixed(1)}</span>
                </div>
                <div style={{ height: 10, background: PKL, borderRadius: 5, overflow: "hidden" }}>
                  <div style={{ width: `${(r.sum / maxSum) * 100}%`, height: "100%", background: i === 0 ? PKD : PK, borderRadius: 5 }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ background: "#fff", borderRadius: 16, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", marginBottom: 14, display: "grid", gap: 10 }}>
          <div>
            <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>응답자 (선택)</div>
            <input value={respondent} onChange={(e) => setRespondent(e.target.value)} placeholder="예: 어머니 / 담임 교사 / 담당 치료사" style={inputStyle} />
          </div>
          <div>
            <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>실시일</div>
            <input type="date" value={doneDate} onChange={(e) => setDoneDate(e.target.value)} style={inputStyle} />
          </div>
        </div>

        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={leave} style={{ ...btnGhost, flex: 1 }}>저장 안 하고 나가기</button>
          <button onClick={() => { clearDraft(); onComplete({
            scaleId, date: doneDate || initialDate || today(), by: respondent.trim() || undefined, answers,
            results: result.results, sorted: result.sorted, top: result.top,
            preInfo: (scale.preInfo && scale.preInfo.length) ? preInfo : undefined,
          }); }} style={{ ...btnPrimary, flex: 2 }}>{isEdit ? "고친 응답 저장하기" : "이 결과 저장하기"}</button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <button onClick={leave} style={{ background: "none", border: "none", color: PKD, fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "16px 0 10px" }}>‹ 나가기</button>

      {draftOffer && (
        <div style={{ background: "#FFF9EE", border: "1px solid #F0D9A8", borderRadius: 12, padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#8A6D3B", lineHeight: 1.6 }}>
          이 기기에 하다 만 {scale.name} 응답({draft0.answers.filter((x) => x != null && x !== "").length}/{scale.items.length}문항{_hasPre(draft0.preInfo) ? " · 앞부분 정보" : ""})이 남아 있습니다. 먼저 이어서 할지 새로 시작할지 골라 주시면 됩니다.
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button onClick={() => { clearDraft(); setDraftOffer(false); }} style={{ ...btnGhost, flex: 1, fontSize: 12.5 }}>새로 시작</button>
            <button onClick={() => { setAnswers([...draft0.answers]); setPreInfo({ ...(draft0.preInfo || {}) }); setDraftOffer(false); }} style={{ ...btnPrimary, flex: 2, fontSize: 12.5 }}>이어서 하기</button>
          </div>
        </div>
      )}

      {/* 헤더 + 진행률 */}
      <div style={{ background: "#fff", borderRadius: 16, padding: 18, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", marginBottom: 16, position: "sticky", top: 62, zIndex: 5 }}>
        <div style={{ fontWeight: 800, fontSize: 17, color: PKD }}>{scale.name}</div>
        <div style={{ fontSize: 12, color: MUTE, marginTop: 2 }}>{scale.fullName}</div>
        <div style={{ fontSize: 12, color: INK, marginTop: 8 }}>대상: <b>{childName}</b> · 목표행동: <b>{target || "미설정"}</b>{isEdit ? <span style={{ color: PKD }}> · 응답 고치는 중</span> : null}</div>
        <div style={{ marginTop: 10, height: 8, background: PKL, borderRadius: 4, overflow: "hidden" }}>
          <div style={{ width: `${(answered / scale.items.length) * 100}%`, height: "100%", background: PK, borderRadius: 4, transition: "width .2s" }} />
        </div>
        <div style={{ fontSize: 11, color: MUTE, marginTop: 5, textAlign: "right" }}>{answered} / {scale.items.length} 문항</div>
      </div>

      {/* 척도 안내 */}
      <div style={{ background: "#FFF9FA", borderRadius: 10, padding: "10px 14px", fontSize: 11.5, color: MUTE, marginBottom: 14, lineHeight: 1.6 }}>
        {scale.scale === "yn" && "각 문항에 예 / 아니오 / 해당 없음으로 답하시면 됩니다."}
        {scale.scale === "q0123" && "각 상황에서 목표행동이 얼마나 자주 나타나는지 고르시면 됩니다. (X 해당 없음 · 0 절대 아님 · 1 드물게 · 2 때때로 · 3 자주)"}
        {scale.scale === "s0to6" && "각 문항에서 목표행동이 얼마나 자주 나타나는지 고르시면 됩니다. (0 전혀 아님 · 1 거의 아님 · 2 가끔 · 3 중간 정도 · 4 대부분 · 5 거의 · 6 언제나)"}
      </div>

      {/* 빈 양식 내려받기: 종이로 뽑아 줄 때 (원장 승인 2026-12-08) */}
      <FormDownloadBox scaleId={scaleId} />

      {/* 종이 설문 사진 자동입력 */}
      <div style={{ background: "#fff", borderRadius: 12, padding: 14, marginBottom: 14, border: `1.5px dashed ${PK}` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 18 }}>📷</span>
          <div style={{ flex: 1, minWidth: 140 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: PKD }}>종이 설문 사진·PDF로 자동입력</div>
            <div style={{ fontSize: 11, color: MUTE, marginTop: 2 }}>외부에서 받은 종이 설문을 찍거나 PDF로 올리면 AI가 응답을 채워요. (PDF가 더 정확해요)</div>
          </div>
          <label style={{ ...btnPrimary, cursor: ocrState === "loading" ? "wait" : "pointer", opacity: ocrState === "loading" ? 0.6 : 1, display: "inline-block" }}>
            {ocrState === "loading" ? "읽는 중..." : "사진/PDF 올리기"}
            <input type="file" accept="image/*,application/pdf" style={{ display: "none" }} disabled={ocrState === "loading"}
              onChange={(e) => onPhoto(e.target.files && e.target.files[0])} />
          </label>
        </div>
        {ocrMsg && (
          <div style={{ marginTop: 10, fontSize: 12, color: ocrState === "error" ? "#C04040" : ocrState === "done" ? "#2e8b57" : MUTE, lineHeight: 1.5 }}>
            {ocrMsg}
          </div>
        )}
      </div>

      {/* FAST 앞부분 정보 (해당 척도만) */}
      {scale.preInfo && scale.preInfo.length ? (
        <div style={{ marginBottom: 14 }}>
          <div style={{ margin: "4px 2px 10px" }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: PKD }}>문제행동 정보</div>
          </div>
          <PreInfoFields fields={scale.preInfo} values={preInfo} onChange={setPre} />
          <div style={{ fontSize: 13.5, fontWeight: 800, color: PKD, margin: "18px 2px 10px" }}>기능 평가 문항</div>
        </div>
      ) : null}

      {/* 문항 */}
      <div style={{ display: "grid", gap: 10 }}>
        {scale.items.map((item, i) => (
          <div key={i} style={{ background: "#fff", borderRadius: 12, padding: 14, boxShadow: "0 1px 6px rgba(212,114,138,0.05)", border: answers[i] != null ? `1.5px solid ${PKL}` : `1.5px solid transparent` }}>
            <div style={{ fontSize: 13.5, lineHeight: 1.5, marginBottom: 10 }}>
              <span style={{ color: PK, fontWeight: 800 }}>{i + 1}.</span> {item.q}
            </div>
            <div style={{ display: "flex", gap: scale.scale === "s0to6" ? 4 : 6, flexWrap: scale.scale === "s0to6" ? "nowrap" : "wrap" }}>
              {opts.map((o) => (
                <button key={o.v} onClick={() => setAnswer(i, o.v)} title={o.hint || ""}
                  style={{
                    // 예/아니오는 넓게, MAS(7칸)는 같은 폭으로 한 줄에, QABF는 내용 폭대로
                    flex: scale.scale === "yn" || scale.scale === "s0to6" ? 1 : "0 0 auto",
                    minWidth: scale.scale === "yn" || scale.scale === "s0to6" ? 0 : 46,
                    padding: o.hint ? (scale.scale === "s0to6" ? "6px 2px" : "6px 8px") : "9px 10px", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 700,
                    border: `1.5px solid ${answers[i] === o.v ? PKD : PKL}`,
                    background: answers[i] === o.v ? PKD : "#fff",
                    color: answers[i] === o.v ? "#fff" : MUTE,
                    display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1.2,
                  }}>
                  {o.label}
                  {/* 점수 뜻을 버튼 안에 함께 표시 (아이패드·휴대폰에서도 보이게) */}
                  {o.hint ? <span style={{ fontSize: 10, fontWeight: 500, marginTop: 2, opacity: 0.85, whiteSpace: scale.scale === "s0to6" ? "normal" : "nowrap", wordBreak: "keep-all", textAlign: "center" }}>{o.hint}</span> : null}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* 하단 완료 버튼 */}
      <div style={{ marginTop: 18, position: "sticky", bottom: 0, paddingBottom: 8 }}>
        <button onClick={finish} disabled={!allDone}
          style={{ ...btnPrimary, width: "100%", padding: "14px", fontSize: 15, opacity: allDone ? 1 : 0.5, cursor: allDone ? "pointer" : "not-allowed" }}>
          {allDone ? "채점하고 결과 보기" : `${scale.items.length - answered}문항 더 응답해 주세요`}
        </button>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════
//  중재안(BIP) 섹션 — 템플릿 기반 생성
// ══════════════════════════════════════════════
function BIPSection({ c, assessments, onUpdateCase, readOnly = false, isAdmin = false, initialFunc = null }) {
  const agg = React.useMemo(() => aggregateFunction(assessments), [assessments]);
  // 고른 기능은 케이스에 저장해 다음에 들어와도 그대로 보이게 한다
  const savedFunc = c.bipFunc && UNIFIED_FUNC_NAME[c.bipFunc] ? c.bipFunc : null;
  const [chosenFuncState, setChosenFuncState] = useState(readOnly && initialFunc && UNIFIED_FUNC_NAME[initialFunc] ? initialFunc : savedFunc); // 원장이 확인 대기 목록에서 열면 요청한 기능으로
  // 내 케이스: 저장된 값을 따름(다른 기기에서 바꾼 것도 반영) / 열람 중인 남의 케이스: 방금 누른 것을 보여 줌(저장 안 됨)
  const chosenFunc = readOnly ? (chosenFuncState || savedFunc) : (savedFunc || chosenFuncState);
  const [secLocal, setSecLocal] = useState(null); // 2차 기능 직접 선택: 열람 전용에서는 화면에만
  const setChosenFunc = (f) => { setChosenFuncState(f); if (!readOnly && onUpdateCase) onUpdateCase({ bipFunc: f }); };

  // 평가가 없으면 안내 (평가는 있는데 모두 0점이면 그렇게 안내)
  if (!agg || !agg.primary) {
    if (assessments && assessments.length > 0) {
      return (
        <div style={{ textAlign: "center", padding: "40px 20px", color: MUTE, background: "#fff", borderRadius: 16 }}>
          <div style={{ fontSize: 28, marginBottom: 8 }}>🧩</div>
          완료된 평가 {assessments.length}건의 점수가 <b style={{ color: PKD }}>모두 0점</b>이어서 기능을 판정할 수 없습니다.<br />
          <span style={{ fontSize: 13 }}>응답을 확인하시거나 다른 척도로 평가를 추가하시면 됩니다.</span>
        </div>
      );
    }
    return (
      <div style={{ textAlign: "center", padding: "40px 20px", color: MUTE, background: "#fff", borderRadius: 16 }}>
        <div style={{ fontSize: 28, marginBottom: 8 }}>🧩</div>
        중재안을 만들려면 먼저 <b style={{ color: PKD }}>간접평가</b>를 1개 이상 완료해 주세요.<br />
        <span style={{ fontSize: 13 }}>평가 결과의 주요 기능에 맞춰 중재안이 자동 생성됩니다.</span>
      </div>
    );
  }

  // 사용할 기능: 사용자가 고른 것 우선, 없으면 집계 1위
  const activeFunc = chosenFunc || agg.primary;
  const highlightFunc = chosenFunc || (agg.ambiguous ? null : agg.primary); // 점수가 비슷해 아직 안 골랐으면 아무 버튼도 칠하지 않음
  // 2차 기능: 점수상 1차·2차로 잡힌 기능 중 지금 고른 기능이 아닌 것
  // 중재를 붙이는 것은 점수가 가장 높은 2차 기능 하나만 (여러 개면 문서가 길어지고 초점이 흐려짐 — 나머지는 1번 칸 기능 표시에만 나옴)
  // 2차 기능은 저절로 넣지 않는다. 점수가 1차와 비슷한 기능이 있으면 추천만 하고, 원장·선생님이 고른 것만 넣는다.
  const secCandidateTier = agg.tiers.filter((t) => (t.tier === "primary" || t.tier === "secondary") && t.func !== activeFunc)[0] || null;
  const secCandidate = activeFunc === "physical" ? null : secCandidateTier ? secCandidateTier.func : null;
  const candPct = secCandidateTier && agg.topScore ? Math.round(secCandidateTier.score / agg.topScore * 100) : 0;
  // 저장값: 기능 이름 = 그 기능을 2차로, "none" = 넣지 않음, 없음 = 아직 안 정함
  const savedSec = c.bipSecFunc === "none" || (c.bipSecFunc && UNIFIED_FUNC_NAME[c.bipSecFunc]) ? c.bipSecFunc : null;
  const chosenSec = readOnly ? (secLocal ?? savedSec) : savedSec;
  const setChosenSec = (f) => { if (readOnly) setSecLocal(f); else if (onUpdateCase) onUpdateCase({ bipSecFunc: f || null }); };
  const secValid = !!chosenSec && chosenSec !== activeFunc;
  const secondaryFuncs = secValid && chosenSec !== "none" ? [chosenSec] : [];
  const secUndecided = !secValid && !!secCandidate; // 추천할 2차가 있는데 아직 안 정함
  // 표적행동 글(표적행동·FAST 앞부분)로 자해·공격, 뛰쳐나가기(이탈)를 알아본다
  const behText = [c.target, c.behaviorDetail, ...(c.records || []).map((r) => r && r.behavior),
    ...(c.assessments || []).map((a) => a.preInfo ? [a.preInfo.behaviorDetail, a.preInfo.behaviorOther, ...(Array.isArray(a.preInfo.behaviors) ? a.preInfo.behaviors : [a.preInfo.behaviors])].filter(Boolean).join(" ") : "")].filter(Boolean).join(" ");
  // 통증: 합친 점수에서 1차와 비슷하거나, 통증 문항이 있는 검사지(FAST·QABF) 하나에서라도 그 검사 1위의 60% 이상이면
  const painInScale = (c.assessments || []).some((a) => {
    const rs = a.results || []; const top = Math.max(0, ...rs.map((x) => x.sum || 0));
    const ph = rs.find((x) => x.f === "auto_neg" || x.f === "physical");
    return ph && top > 0 && (ph.sum || 0) > 0 && (ph.sum || 0) >= top * 0.6;
  });
  // 자해·공격: 표적행동·평가지에 있으면 늘, ABC 기록에만 있으면 강도 '중등도' 이상일 때만 본다
  const coreText = [c.target, c.behaviorDetail, ...(c.assessments || []).map((a) => a.preInfo ? [a.preInfo.behaviorDetail, a.preInfo.behaviorOther, ...(Array.isArray(a.preInfo.behaviors) ? a.preInfo.behaviors : [a.preInfo.behaviors])].filter(Boolean).join(" ") : "")].filter(Boolean);
  const heavyRecs = (c.records || []).filter((r) => r && /중등도|중도/.test(String(r.severity || ""))).map((r) => r.behavior);
  const bipFlags = {
    teen: isTeenAge(c.age) || isTeenAge(ageOf(c)),
    harmful: harmText(coreText.join(" ")) || harmText(heavyRecs.join(" ")) || spitAtPerson([...coreText, ...heavyRecs]),
    ...(() => { const k = harmKinds([...coreText, ...heavyRecs], spitAtPerson([...coreText, ...heavyRecs]), (c.assessments || []).flatMap((a) => a.preInfo ? (Array.isArray(a.preInfo.behaviors) ? a.preInfo.behaviors : [a.preInfo.behaviors]) : []).filter(Boolean).map(String)); return { sib: k.sib, aggr: k.aggr }; })(),
    elope: ELOPE_RE.test(behText),
    sibKind: sibKindOf([...coreText, ...heavyRecs].join(" . ")),
    dropDown: /(드러눕|드러누|드러누워|바닥에\s*(눕|누워|누움|드러)|누워서\s*(안\s*일어|버티|버팀))/.test(coreText.join(" ")), // 바닥에 드러눕기 (2026-12-09)
    older: (() => { const a = String(c.age || "") + " " + String(ageOf(c) || ""); const m = a.match(/(\d+)\s*세/) || a.match(/^\s*(\d+)/); return (m && +m[1] >= 7) || /(초|중|고)\s*\d|초등|중학|고등/.test(a); })(), // 학령기 이상 (2026-12-08)
    grab: GRAB_RE.test(behText),
    // 빼앗기와 음식이 같은 행동 글 하나에 함께 있을 때만 (다른 기록의 '간식 시간' 등에 걸리지 않게)
    food: [c.target, c.behaviorDetail, ...(c.records || []).map((r) => r && r.behavior)].some((x) => GRAB_RE.test(String(x || "")) && FOOD_RE.test(String(x || ""))),
    objToo: /장난감|물건|휴대폰|연필|학용품|교구|블록|인형|공을|책을/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    undress: UNDRESS_RE.test(behText),
    seat: SEAT_RE.test(behText) && !ELOPE_RE.test(behText),
    // 표적행동이 비어 있지 않고 소리가 나는 행동이 아니면 '소리·느낌 줄이기' 예시를 뺀다
    noSoundEx: !!String(c.target || "").trim() && !SOUND_RE.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    painCheck: painInScale || agg.tiers.some((t) => t.func === "physical" && (t.tier === "primary" || t.tier === "secondary")),
    classType: c.classType || "",
    targetText: [c.target, c.behaviorDetail].filter(Boolean).join(" "),
    face: /얼굴|뺨|눈을|눈 주변|턱/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    classElope: /교실|수업|치료실/.test(c.target || "") && !/집|현관|도로|찻길|길로|건물 밖|학교 밖|센터 밖|교문|운동장|교외/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    // 주로 쓰는 의사소통: 고른 값, 없으면 '의사소통 수준' 글에서 짐작 (원장 승인 2026-12-09)
    commMode: c.commMode || (/무발화|그림|PECS|카드|AAC/i.test(c.comm || "") ? "그림·카드" : /몸짓|제스처|손짓/.test(c.comm || "") ? "몸짓" : /구어|단어|문장|말/.test(c.comm || "") ? "말" : ""),
    // 입으로 하는 행동인지: 감각 예시를 아이에게 맞춘다 (2026-12-09)
    oral: /입|씹|빨(기|아|고)|깨물|물어|물기|핥/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    // 어른을 향한 공격, 던지기·엎기, 찢기 (나4·나5, 2026-12-09)
    adultAggr: /(선생님|교사|치료사|엄마|아빠|부모|어른|보조\s*인력)[^,.]{0,12}(때리|밀|치기|치고|꼬집|할퀴|물기|물어|발로|차기|차고|침)/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    throwObj: /(던지|엎(?!질|지르)|뒤집|부수|넘어뜨)/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    tear: /찢/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    vocal: /혼잣말|중얼|흥얼|소리\s*(반복|내기|를 내)|소리를 반복/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
    shout: /소리\s*(를\s*)?(막\s*)?(지르|지름|질러|질렀)|고함|소리치|괴성|비명|고래고래/.test([c.target, c.behaviorDetail].filter(Boolean).join(" ")),
  };
  const bip = generateBIP(activeFunc, c.name, c.target, c.type, secondaryFuncs, bipFlags);
  // 점수 추천과 다른 기능을 2차로 고른 경우에만 문서에 '직접 선택'으로 적는다
  if (bip && secondaryFuncs.length && !agg.tiers.some((t) => t.func === secondaryFuncs[0] && (t.tier === "primary" || t.tier === "secondary"))) bip.secManual = true;
  // 다른 기능으로 저장해 둔 편집본이 있으면 알려 준다 (말없이 사라진 것처럼 보이지 않게)
  const otherEditFuncs = Object.keys(UNIFIED_FUNC_NAME).filter((f) => f !== highlightFunc && (
    c[`editedBip_${bip.setting}_${f}`] || c[`editedParent_${bip.setting}_${f}`] ||
    (c[`editedBip_${bip.setting}`] && c[`editedBip_${bip.setting}`].func === f) ||
    (c[`editedParent_${bip.setting}`] && c[`editedParent_${bip.setting}`].func === f)
  ));

  return (
    <div>
      {/* 평가 요약 */}
      <div style={{ background: "#fff", borderRadius: 14, padding: 16, boxShadow: "0 2px 12px rgba(212,114,138,0.06)", marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>📊 평가 종합 ({assessments.length}개)</div>
        <div style={{ display: "grid", gap: 6 }}>
          {agg.detail.map((d, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
              <span style={{ color: MUTE }}>{SCALES[d.scale].name}</span>
              <span style={{ fontWeight: 600, color: d.zero ? MUTE : undefined }}>{d.zero ? d.raw : (d.funcs && d.funcs.length > 1 && !/동점/.test(d.raw)) ? `${d.raw} → ${d.funcs.map((f) => UNIFIED_FUNC_NAME[f].split(" (")[0]).join("·")} 중 직접 확인` : d.tie ? `${d.raw} → 직접 확인` : `${d.raw} → ${UNIFIED_FUNC_NAME[d.func].split(" (")[0]}`}</span>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 10, padding: "8px 12px", background: PKL, borderRadius: 8, fontSize: 12.5 }}>
          종합 추정 주요기능: <b style={{ color: PKD }}>{agg.ambiguous ? agg.ambiguousFuncs.map((f) => UNIFIED_FUNC_NAME[f].split(" (")[0]).join(" · ") + " (비슷함)" : UNIFIED_FUNC_NAME[agg.primary].split(" (")[0]}</b>
        </div>
        {agg.ambiguous && (
          <div style={{ marginTop: 8, padding: "9px 12px", background: "#FFF6E9", border: "1px solid #F0D9A8", borderRadius: 8, fontSize: 12.5, color: "#8A6D3B", lineHeight: 1.6 }}>
            ⚠ <b>{agg.ambiguousFuncs.map((f) => UNIFIED_FUNC_NAME[f].split(" (")[0]).join(", ")}</b> 기능의 점수가 비슷하게 나왔습니다. 여러 기능이 함께 작용할 수 있으니, 원자료와 임상 관찰을 바탕으로 아래에서 중재 대상 기능을 직접 확인·선택해 주세요.
          </div>
        )}
      </div>

      {/* 기능 선택 (평가 결과가 갈릴 때 수동 조정) */}
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 12, color: MUTE, marginBottom: 6, fontWeight: 600 }}>중재 대상 기능 선택</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 6 }}>
          {Object.keys(UNIFIED_FUNC_NAME).map((f) => (
            <button key={f} onClick={() => setChosenFunc(f)}
              style={{ padding: "10px 8px", borderRadius: 9, cursor: "pointer", fontSize: 12.5, fontWeight: 700,
                border: `1.5px solid ${highlightFunc === f ? PKD : PKL}`,
                background: highlightFunc === f ? PKD : "#fff",
                color: highlightFunc === f ? "#fff" : MUTE,
                position: "relative" }}>
              {UNIFIED_FUNC_NAME[f].split(" (")[0]}
              {(() => { const t = agg.tiers.find((x) => x.func === f && x.tier !== "minor"); return t ? <span style={{ marginLeft: 4, fontSize: 10, opacity: 0.85 }}>(점수상 {TIER_LABEL[t.tier].replace(" 기능", "")})</span> : null; })()}
            </button>
          ))}
        </div>
        {activeFunc !== "physical" && !(agg.ambiguous && !chosenFunc) && ( /* 점수가 비슷해 1차를 아직 안 골랐으면 2차는 1차를 고른 뒤에 */
          <>
            <div style={{ fontSize: 12, color: MUTE, margin: "12px 0 6px", fontWeight: 600 }}>2차 기능 (함께 넣을 중재)</div>
            {secUndecided && (
              <div data-testid="sec-suggest" style={{ marginBottom: 8, padding: "9px 12px", background: "#F5F0FA", border: "1px solid #D9C9F0", borderRadius: 8, fontSize: 12.5, color: "#5A4A78", lineHeight: 1.6 }}>
                💡 <b>{UNIFIED_FUNC_NAME[secCandidate].split(" (")[0]}</b> 점수도 1차와 비슷하게 높습니다 (1차의 {candPct}%).
                ABC 기록·관찰에서도 함께 보이면 2차로 넣고, 아니면 넣지 않음을 누르거나 관찰에 맞는 기능을 고르세요.
                <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  <button onClick={() => setChosenSec(secCandidate)} style={{ fontSize: 12, fontWeight: 700, color: "#fff", background: "#8A6FB0", border: "none", borderRadius: 7, padding: "5px 10px", cursor: "pointer" }}>{UNIFIED_FUNC_NAME[secCandidate].split(" (")[0]} 2차로 넣기</button>
                  <button onClick={() => setChosenSec("none")} style={{ fontSize: 12, fontWeight: 700, color: MUTE, background: "#fff", border: `1px solid ${PKL}`, borderRadius: 7, padding: "5px 10px", cursor: "pointer" }}>넣지 않음</button>
                </div>
              </div>
            )}
            <div data-testid="sec-picker" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {[...Object.keys(UNIFIED_FUNC_NAME).filter((f) => f !== activeFunc).map((f) => ({ k: f, label: UNIFIED_FUNC_NAME[f].split(" (")[0] + (f === secCandidate ? " (점수상 추천)" : "") })),
                { k: "none", label: "넣지 않음" }].map((o) => {
                const on = secValid && chosenSec === o.k;
                return (
                  <button key={String(o.k)} onClick={() => setChosenSec(o.k)}
                    style={{ padding: "7px 10px", borderRadius: 8, cursor: "pointer", fontSize: 12, fontWeight: 700,
                      border: `1.5px solid ${on ? "#8A6FB0" : PKL}`, background: on ? "#8A6FB0" : "#fff", color: on ? "#fff" : MUTE }}>{o.label}</button>
                );
              })}
            </div>
            <div style={{ marginTop: 6, fontSize: 11, color: MUTE, lineHeight: 1.6 }}>
              {!secValid
                ? (secCandidate ? "아직 정하지 않아 1차 중재만 들어가 있습니다." : "점수가 1차와 비슷한 기능이 없어 1차 중재만 들어가 있습니다. 관찰상 함께 작용하는 기능이 있으면 고르세요.")
                : chosenSec === "none" ? "2차 중재를 넣지 않았습니다."
                : bip && bip.secManual ? "점수 추천과 다르게 고른 2차 기능입니다. 문서 1번 칸에 '직접 선택'으로 표시됩니다."
                : "고른 2차 기능의 중재가 2~4번에 [2차] 표시로 들어갑니다."}
            </div>
          </>
        )}
        {otherEditFuncs.length > 0 && (
          <div style={{ marginTop: 8, fontSize: 11.5, color: "#8A6D3B", background: "#FFF9EE", borderRadius: 8, padding: "7px 10px", lineHeight: 1.6 }}>
            ✎ <b>{otherEditFuncs.map((f) => UNIFIED_FUNC_NAME[f].split(" (")[0]).join(", ")}</b> 기능으로 고쳐 둔 편집본이 따로 저장되어 있습니다. 그 기능을 누르면 보입니다.
          </div>
        )}
      </div>

      {/* 생성된 BIP: 점수가 비슷하게 갈리면 기능을 직접 고르기 전에는 만들지 않는다 (잘못된 기능의 중재안이 그대로 나가지 않게) */}
      {agg.ambiguous && !chosenFunc ? (
        <div style={{ textAlign: "center", padding: "32px 20px", color: "#8A6D3B", background: "#FFF9EE", border: "1px solid #F0D9A8", borderRadius: 16, fontSize: 13.5, lineHeight: 1.7 }}>
          <b>{agg.ambiguousFuncs.map((f) => UNIFIED_FUNC_NAME[f].split(" (")[0]).join(", ")}</b> 기능의 점수가 비슷해서 중재안을 바로 만들지 않았습니다.<br />
          ABC 기록과 관찰을 바탕으로 위 <b>중재 대상 기능 선택</b>에서 기능을 골라 주시면 중재안이 만들어집니다.
        </div>
      ) : (
        <BIPDocument bip={bip} c={c} agg={agg} onUpdateCase={onUpdateCase} readOnly={readOnly} isAdmin={isAdmin} secPending={secUndecided ? secCandidate : null} secOnlyOnScreen={readOnly && secLocal != null && secLocal !== savedSec} />
      )}
    </div>
  );
}

// ── BIP 문서 렌더 ───────────────────────────────
function BIPDocument({ bip, c, agg, onUpdateCase, readOnly = false, isAdmin = false, secPending = null, secOnlyOnScreen = false }) {
  // 중재안 제공일: 환경(학교/센터)별로 따로 저장
  const provideKey = bip.setting === "school" ? "provideDateSchool" : "provideDateCenter";
  const [provideDate, setProvideDate] = useState(c[provideKey] || today());
  const changeProvideDate = (v) => {
    setProvideDate(v);
    onUpdateCase && onUpdateCase({ [provideKey]: v }); // 해당 환경 칸에 영구 저장
  };
  // 환경(학교↔센터) 전환 시 그 환경에 저장된 제공일로 다시 맞춤
  useEffect(() => {
    setProvideDate(c[provideKey] || today());
  }, [provideKey]);
  const [aiState, setAiState] = useState("idle"); // idle | loading | done | error
  const [aiErr, setAiErr] = useState("");
  const [viewMode, setViewMode] = useState("expert"); // expert | parent
  // AI 결과는 케이스에 기능별로 저장한다 (탭을 옮기거나 나갔다 와도 남고, 기능을 바꾸면 그 기능 것만 보임)
  const aiKey = `aiBip_${bip.setting}_${bip.func}`;
  const aiParentKey = `aiParent_${bip.setting}_${bip.func}`;
  const [aiLocal, setAiLocal] = useState({});         // 저장이 막힌 경우(남의 케이스)에도 화면에는 보이게
  // 내 케이스는 케이스에 저장된 값만 씀(다른 기기 변경도 따라감), 열람 중인 남의 케이스는 화면에만 기억
  const aiBipRaw = (readOnly && aiKey in aiLocal ? aiLocal[aiKey] : c[aiKey]) || null;
  // 2차 기능을 바꾸기 전에 만든 AI 글은 쓰지 않는다 (1번 칸 기능과 2~4번 내용이 어긋나지 않게)
  const aiStale = !!aiBipRaw && secsDiffer(aiBipRaw, bip.secondaryFuncs);
  const aiBip = aiStale ? null : aiBipRaw;
  const setAiBip = (v) => { if (readOnly) setAiLocal((m) => ({ ...m, [aiKey]: v })); else if (onUpdateCase) onUpdateCase({ [aiKey]: v }); };
  const parentAiRaw = (readOnly && aiParentKey in aiLocal ? aiLocal[aiParentKey] : c[aiParentKey]) || null;
  const parentAiStale = !!parentAiRaw && Array.isArray(parentAiRaw._secs) && !sameSecs(parentAiRaw._secs, bip.secondaryFuncs);
  const parentAi = parentAiStale ? null : parentAiRaw; // AI가 변환한 부모님용 { why, prevent, teach, respond }
  const setParentAi = (v) => { if (readOnly) setAiLocal((m) => ({ ...m, [aiParentKey]: v })); else if (onUpdateCase) onUpdateCase({ [aiParentKey]: v }); };
  const [parentAiState, setParentAiState] = useState("idle"); // idle | loading | error
  const [parentAiErr, setParentAiErr] = useState("");
  // 부모용 기준값(편집 시작점): AI변환 > 템플릿
  const parentBase = parentAi || parentBipFor(bip.func, bip.setting, bip.secondaryFuncs, bip.flags);
  // 부모용 편집본 (환경별, 기능 불일치 시 무시)
  // 편집본은 기능마다 따로 저장 (예전 방식으로 저장된 것도 기능이 같으면 읽음)
  const pEditKey = `editedParent_${bip.setting}_${bip.func}`;
  const pLegacyKey = bip.setting === "school" ? "editedParent_school" : "editedParent_center";
  const savedParent = c[pEditKey] || (c[pLegacyKey] && c[pLegacyKey].func === bip.func ? c[pLegacyKey] : null);
  const [pEditing, setPEditing] = useState(false);
  const [pDraft, setPDraft] = useState(null);
  const [pErr, setPErr] = useState("");
  const pEmptyPhotos = { prevent: [], teach: [], respond: [] };
  // 표시용 부모 콘텐츠: 편집본 > AI/템플릿
  const parentContent = {
    why: savedParent?.why ?? parentBase.why,
    prevent: savedParent?.prevent?.length ? savedParent.prevent : parentBase.prevent,
    teach: savedParent?.teach?.length ? savedParent.teach : parentBase.teach,
    respond: savedParent?.respond?.length ? savedParent.respond : parentBase.respond,
  };
  const parentPhotos = savedParent?.photos ?? pEmptyPhotos;
  // 시각카드: 편집본에 저장된 목록 우선, 없으면 기능별 기본
  const baseVisualCards = getVisualCards(bip.func, { parent: true, bodyText: [...(parentBase.prevent || []), ...(parentBase.teach || []), ...(parentBase.respond || [])].join(" "), secs: bip.secondaryFuncs, teen: bip.flags && bip.flags.teen, foodOnly: !!(bip.flags && bip.flags.foodOnly), commMode: bip.flags && bip.flags.commMode, school: bip.setting === "school", pain: !!(bip.flags && (bip.flags.painFirst || bip.flags.noExt)) });
  const showVisualCards = savedParent?.visualCards ?? baseVisualCards;
  // 지금 부모님용 화면에 어떤 글이 보이는지: 직접 고친 글 / AI 글 / 기본 문안
  const pTextEdited = !!savedParent && !(parentContent.why === parentBase.why && sameList(parentContent.prevent, parentBase.prevent)
    && sameList(parentContent.teach, parentBase.teach) && sameList(parentContent.respond, parentBase.respond));
  const pSource = pTextEdited ? "edit" : parentAi ? "ai" : "base";
  const pEditSecOff = pTextEdited && Array.isArray(savedParent._secs) && !sameSecs(savedParent._secs, bip.secondaryFuncs);
  const photoCount = (ph) => Object.values(ph || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);
  // 글 말고도 직접 넣은 것(사진·고른 카드)이 있는지
  const hasExtraP = !!savedParent && (photoCount(savedParent.photos) > 0 || !!savedParent.visualCards);
  const [undoPar, setUndoPar] = useState(null);
  const applyParentAi = () => {
    if (!parentAi || !savedParent || !onUpdateCase) return;
    setUndoPar(savedParent);
    onUpdateCase({ [pEditKey]: { ...savedParent, func: bip.func, why: undefined, prevent: [], teach: [], respond: [], _secs: bip.secondaryFuncs || [] } }); // 빈 칸 → AI 글을 따라감
  };
  const undoParentAi = () => { if (undoPar && onUpdateCase) onUpdateCase({ [pEditKey]: undoPar }); setUndoPar(null); };

  const startPEdit = () => {
    setPDraft({
      why: parentContent.why,
      prevent: [...parentContent.prevent], teach: [...parentContent.teach], respond: [...parentContent.respond],
      photos: {
        prevent: [...(parentPhotos.prevent || [])],
        teach: [...(parentPhotos.teach || [])],
        respond: [...(parentPhotos.respond || [])],
      },
      visualCards: [...showVisualCards],
    });
    setPEditing(true);
  };
  const cancelPEdit = () => { setPEditing(false); setPDraft(null); setPErr(""); };
  const savePEdit = () => {
    const cleaned = {
      func: bip.func,
      why: (pDraft.why.trim() && pDraft.why.trim() !== parentBase.why) ? pDraft.why.trim() : undefined,
      prevent: changedList(pDraft.prevent, parentBase.prevent),
      teach: changedList(pDraft.teach, parentBase.teach),
      respond: changedList(pDraft.respond, parentBase.respond),
      photos: pDraft.photos,
      visualCards: pDraft.visualCards,
      _secs: bip.secondaryFuncs || [],
    };
    const approx = JSON.stringify(cleaned).length;
    if (approx > 4_000_000) { setPErr("사진 용량이 너무 큽니다. 사진 수를 줄인 뒤 저장해 주세요."); return; }
    onUpdateCase && onUpdateCase({ [pEditKey]: cleaned });
    setPEditing(false); setPDraft(null); setUndoPar(null);
  };
  const resetPEdit = () => {
    if (!window.confirm("부모님용 편집본을 지우고 원래 문안으로 돌릴까요?\n고친 글과 넣은 사진, 고른 시각카드가 모두 지워지며 되돌릴 수 없습니다.")) return;
    const patch = { [pEditKey]: null };
    if (c[pLegacyKey] && c[pLegacyKey].func === bip.func) patch[pLegacyKey] = null;
    onUpdateCase && onUpdateCase(patch); setPEditing(false); setPDraft(null); setUndoPar(null);
  };
  const setPField = (k, v) => setPDraft((d) => ({ ...d, [k]: v }));
  const setPItem = (k, i, v) => setPDraft((d) => ({ ...d, [k]: d[k].map((x, j) => j === i ? v : x) }));
  const addPItem = (k) => setPDraft((d) => ({ ...d, [k]: [...d[k], ""] }));
  const removePItem = (k, i) => setPDraft((d) => ({ ...d, [k]: d[k].filter((_, j) => j !== i) }));
  const addPPhotos = async (section, fileList) => {
    setPErr("");
    try {
      const files = Array.from(fileList).slice(0, 6);
      const encoded = [];
      for (const f of files) encoded.push(await storeBipPhoto(await compressImage(f, 1600, 0.88)));
      setPDraft((d) => {
        const nextPhotos = { ...d.photos, [section]: [...d.photos[section], ...encoded] };
        if (JSON.stringify({ ...d, photos: nextPhotos }).length > 4_000_000) {
          setPErr("사진을 더 추가하면 저장 용량을 초과합니다."); return d;
        }
        return { ...d, photos: nextPhotos };
      });
    } catch (e) { setPErr("사진을 추가하지 못했습니다: " + e.message); }
  };
  const removePPhoto = (section, i) => setPDraft((d) => ({ ...d, photos: { ...d.photos, [section]: d.photos[section].filter((_, j) => j !== i) } }));
  const removePVisualCard = (i) => setPDraft((d) => ({ ...d, visualCards: d.visualCards.filter((_, j) => j !== i) }));
  const addPVisualCard = (card) => setPDraft((d) => ({ ...d, visualCards: [...d.visualCards, card] }));
  const setPCardSlotPhoto = (cardIdx, slotIdx, dataUrl) =>
    setPDraft((d) => ({
      ...d,
      visualCards: d.visualCards.map((c, ci) => {
        if (ci !== cardIdx) return c;
        const photos = [...(c.photos || [])];
        photos[slotIdx] = dataUrl;
        return { ...c, photos };
      }),
    }));
  // 환경/기능 바뀌면 부모 편집 폐기
  useEffect(() => { setPEditing(false); setPDraft(null); }, [pEditKey, bip.func]);

  const runParentAI = async () => {
    if (!BIP_WRITE_AI_ON) return; // AI 글쓰기는 꺼 둠 (2026-12-01)
    setParentAiState("loading"); setParentAiErr(""); setUndoPar(null);
    try {
      // 선생님이 고친 전문가용(또는 AI 생성본) 내용을 바탕으로 부모님용을 만든다
      // 부모용 AI의 바탕: 선생님이 고친 부모님용 편집본이 있으면 그것, 없으면 원장 기본 문안 (예전 AI 결과는 바탕으로 쓰지 않음)
      const defP = parentBipFor(bip.func, bip.setting, bip.secondaryFuncs, bip.flags);
      // 2차 기능이 맞지 않는 옛 편집본은 바탕으로 쓰지 않는다
      const sp = pEditSecOff ? null : savedParent;
      const pBase = {
        why: sp?.why ?? defP.why,
        prevent: sp?.prevent?.length ? sp.prevent : defP.prevent,
        teach: sp?.teach?.length ? sp.teach : defP.teach,
        respond: sp?.respond?.length ? sp.respond : defP.respond,
      };
      const r = await enhanceParentBIP({ ...bip, hypothesis: showHyp,
        antecedent: expEditSecOff ? baseAnt : showAnt, replacement: expEditSecOff ? baseRep : showRep, consequence: expEditSecOff ? baseCon : showCon }, c, pBase);
      r._secs = bip.secondaryFuncs || [];
      setParentAi(r);
      setParentAiState("idle");
    } catch (e) {
      setParentAiErr(e.message || "AI 변환 중 문제가 발생했어요.");
      setParentAiState("error");
    }
  };
  const clearParentAI = () => {
    if (!window.confirm("AI가 만든 부모님용 안내를 지우고 기본 문안으로 돌릴까요?\n" + (BIP_WRITE_AI_ON ? "다시 보려면 AI로 새로 만드셔야 합니다." : "지금은 AI가 꺼져 있어, 지운 뒤에는 다시 만들 수 없습니다."))) return;
    setParentAi(null); setParentAiState("idle"); setParentAiErr(""); };

  const usingAi = !!aiBip;

  // ── 사용자 편집 (가설·의미·3섹션) ──
  const editKey = `editedBip_${bip.setting}_${bip.func}`;
  const legacyEditKey = bip.setting === "school" ? "editedBip_school" : "editedBip_center";
  // 기준값: AI 있으면 AI, 없으면 템플릿 (편집 시작점)
  // 예전에 만든 AI 글·고친 글에 나중에 생긴 ※ 안전 문장(자해·공격, 통증 확인 등)이 없으면 다시 넣는다 (원장 승인 2026-11-15)
  const baseAnt = usingAi ? keepStarItems(aiBip.antecedent, bip.antecedent) : bip.antecedent;
  const baseRep = usingAi ? keepStarItems(aiBip.replacement, bip.replacement) : bip.replacement;
  const baseCon = usingAi ? keepStarItems(aiBip.consequence, bip.consequence) : bip.consequence;
  const baseHyp = (usingAi && aiBip.hypothesis) || bip.hypothesis;
  const baseMean = FUNC_MEANING(bip.func, c.name, c.target, bip.setting, !!(bip.flags && bip.flags.teen));

  const savedEdit = c[editKey] || (c[legacyEditKey] && c[legacyEditKey].func === bip.func ? c[legacyEditKey] : null); // 기능별 편집본
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null); // 편집 중 임시본

  // 표시용: 저장된 편집본 > AI/템플릿
  const showHyp = savedEdit?.hypothesis ?? baseHyp;
  const showMean = savedEdit?.meaning ?? baseMean;
  const showAnt = savedEdit?.antecedent?.length ? keepStarItems(savedEdit.antecedent, bip.antecedent) : baseAnt; // 항목을 다 지웠으면 기본 문안
  const showRep = savedEdit?.replacement?.length ? keepStarItems(savedEdit.replacement, bip.replacement) : baseRep;
  const showCon = savedEdit?.consequence?.length ? keepStarItems(savedEdit.consequence, bip.consequence) : baseCon;
  // 지금 전문가용 2~4번에 어떤 글이 보이는지: 직접 고친 글 / AI 글 / 기본 문안
  const expTextEdited = !!savedEdit && !(sameList(showAnt, baseAnt) && sameList(showRep, baseRep) && sameList(showCon, baseCon));
  const expSource = expTextEdited ? "edit" : usingAi ? "ai" : "base";
  const expEditSecOff = expTextEdited && secsDiffer(savedEdit, bip.secondaryFuncs);
  const hasExtraE = !!savedEdit && (photoCount(savedEdit.photos) > 0 || !!savedEdit.visualCards || (savedEdit.hypothesis != null && savedEdit.hypothesis !== baseHyp) || (savedEdit.meaning != null && savedEdit.meaning !== baseMean));
  const [undoExp, setUndoExp] = useState(null);
  const applyExpertAi = () => {
    if (!aiBip || !savedEdit || !onUpdateCase) return;
    const filled = aiBip._filled || [];
    // AI가 쓰지 못한 칸은 고친 글을 그대로 둔다
    // 빈 칸으로 두면 화면은 AI 글을 따라간다. AI가 쓰지 못한 칸은 고친 글을 두되, 2차 기능이 맞지 않는 옛 글이면 두지 않는다
    const keep = (k) => !expEditSecOff && filled.includes(k) && savedEdit[k] && savedEdit[k].length ? savedEdit[k] : [];
    setUndoExp(savedEdit);
    onUpdateCase({ [editKey]: { ...savedEdit, func: bip.func, antecedent: keep("antecedent"), replacement: keep("replacement"), consequence: keep("consequence"), _secs: bip.secondaryFuncs || [] } });
  };
  const undoExpertAi = () => { if (undoExp && onUpdateCase) onUpdateCase({ [editKey]: undoExp }); setUndoExp(null); };
  // 사진(섹션별 배열). 편집본에만 존재
  const emptyPhotos = { antecedent: [], replacement: [], consequence: [] };
  const showPhotos = savedEdit?.photos ?? emptyPhotos;
  // 시각카드: 편집본에 저장된 목록 우선, 없으면 기능별 기본
  const baseVisualCardsX = getVisualCards(bip.func, { bodyText: [...(bip.antecedent || []), ...(bip.replacement || []), ...(bip.consequence || [])].join(" "), secs: bip.secondaryFuncs, teen: bip.flags && bip.flags.teen, foodOnly: !!(bip.flags && bip.flags.foodOnly), commMode: bip.flags && bip.flags.commMode, school: bip.setting === "school", pain: !!(bip.flags && (bip.flags.painFirst || bip.flags.noExt)) });
  const showVisualCardsX = savedEdit?.visualCards ?? baseVisualCardsX;

  // ── 원장 확인(승인): 선생님 BIP는 원장이 확인한 내용과 같을 때만 PDF·복사 가능 ──
  // 확인한 뒤 내용(전문가용 글·부모님용 글)이 바뀌면 다시 확인받아야 한다.
  const approvalKey = `approval::${c._ownerId || "self"}::${c.id}::${bip.setting}::${bip.func}`;
  const approvalSig = React.useMemo(() => hashText(
    bipToText({ ...bip, hypothesis: showHyp, antecedent: showAnt, replacement: showRep, consequence: showCon, _meaning: showMean }, c, agg) +
    "\n" + JSON.stringify([parentContent.why, parentContent.prevent, parentContent.teach, parentContent.respond]) +
    // 사진·시각카드도 바뀌면 다시 확인 (사진은 개수와 크기 지문만)
    "\n" + JSON.stringify([showPhotos, parentPhotos].map((ph) => Object.keys(ph || {}).sort().map((k) => (ph[k] || []).map((src) => String(src || "").length + String(src || "").slice(-24)).join(",")))) +
    "\n" + hashText(JSON.stringify([showVisualCardsX, showVisualCards]))
  // 화면이 다시 그려질 때마다가 아니라, 케이스 내용·기능·화면 전용 AI가 바뀔 때만 다시 계산
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [c, bip.func, bip.setting, aiLocal, agg, (bip.secondaryFuncs || []).join(","), bip.secManual]);
  const [approval, setApproval] = useState(null);
  const [approvalState, setApprovalState] = useState("loading"); // loading | ready | error
  const [approvalBusy, setApprovalBusy] = useState(false);
  const requestKey = approvalKey.replace(/^approval::/, "request::");
  const [request, setRequest] = useState(null);
  const loadApproval = React.useCallback(async () => {
    setApprovalState("loading");
    const [v, rq] = await Promise.all([bipStore.get(approvalKey), isAdmin ? Promise.resolve(null) : bipStore.get(requestKey)]);
    setApproval(v && typeof v === "object" ? v : null);
    setRequest(rq && typeof rq === "object" ? rq : null);
    setApprovalState("ready");
  }, [approvalKey, requestKey, isAdmin]);
  // 선생님: 원장님께 확인 요청 (원장 첫 화면 '확인 기다리는 BIP'에 뜬다)
  const sendRequest = async () => {
    setApprovalBusy(true);
    const val = { hash: approvalSig, at: new Date().toISOString(), caseId: c.id, ownerId: c._ownerId || "", child: c.name || "", teacher: c.owner || "", type: c.type, setting: bip.setting, func: bip.func, funcName: (bip.funcName || "").split(" (")[0] };
    const r = await bipStore.set(requestKey, val);
    setApprovalBusy(false);
    if (!r) { window.alert("확인 요청을 보내지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요."); return; }
    setRequest(val);
  };
  useEffect(() => { if (!isAdmin || readOnly) loadApproval(); }, [loadApproval, isAdmin, readOnly]);
  const approved = !!(approval && approval.hash === approvalSig);
  const needsApproval = !isAdmin;              // 원장 본인 문서는 바로 인쇄
  // 표적행동이 비어 있으면 PDF 저장·복사를 잠근다 (원장 승인 2026-12-07)
  const blankTarget = !targetLabel(c && c.target, "");
  const exportLocked = (needsApproval && !approved) || blankTarget;
  const reviewMode = isAdmin && readOnly; // 원장이 선생님 BIP를 확인하는 화면: 기본 문안과 다른 문장만 표시
  const aiOnlyOnScreen = readOnly && (aiKey in aiLocal || aiParentKey in aiLocal || secOnlyOnScreen); // 원장이 화면에서만 돌린 AI 결과·바꾼 2차 기능은 승인 대상 아님
  const approveNow = async () => {
    setApprovalBusy(true);
    // 원장 화면의 선생님 자료가 오래됐을 수 있으니, 확인 직전에 최신 내용과 같은지 본다
    try {
      if (c._ownerId) {
        const rows = await adminGetUserData(c._ownerId);
        const row = (rows || []).find((r) => r.key === "cases");
        const latest = row?.value ? (JSON.parse(row.value) || []).find((x) => x.id === c.id) : null;
        // 문서 내용에 쓰이는 칸만 비교 (ABC 기록 추가·제공일 같은 다른 변경으로 거절되지 않게)
        const docPart = (o) => Object.keys(o || {}).filter((k) => /^(editedBip_|editedParent_|aiBip_|aiParent_)/.test(k) || ["name", "target", "type", "assessments", "bipFunc", "bipSecFunc", "likes", "comm", "commMode", "classType", "behaviorDetail", "triggers"].includes(k)).sort().reduce((m, k) => { m[k] = o[k]; return m; }, {});
        const stable = (o) => JSON.stringify(docPart(o), (k, v) => (v && typeof v === "object" && !Array.isArray(v)) ? Object.keys(v).sort().reduce((m, kk) => { m[kk] = v[kk]; return m; }, {}) : v);
        if (!latest) {
          setApprovalBusy(false);
          window.alert("선생님의 최신 내용을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.");
          return;
        }
        if (stable(latest) !== stable(c)) {
          setApprovalBusy(false);
          window.alert("선생님이 그 뒤에 내용을 고쳤습니다.\n화면을 새로고침해서 최신 내용을 읽어 보신 뒤 다시 확인해 주세요.");
          return;
        }
      }
    } catch (e) {
      setApprovalBusy(false);
      window.alert("선생님의 최신 내용을 확인하지 못했습니다. 다시 눌러 주세요.");
      return;
    }
    const r = await bipStore.set(approvalKey, { hash: approvalSig, at: new Date().toISOString(), func: bip.func });
    setApprovalBusy(false);
    if (!r) { window.alert("확인 저장에 실패했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요."); return; }
    setApproval({ hash: approvalSig, at: new Date().toISOString(), func: bip.func });
  };
  const revokeApproval = async () => {
    if (!window.confirm("확인을 취소할까요? 선생님 화면에서 PDF 저장·복사가 다시 잠깁니다.")) return;
    setApprovalBusy(true);
    const r = await bipStore.set(approvalKey, { hash: "", at: new Date().toISOString(), revoked: true });
    setApprovalBusy(false);
    if (!r) { window.alert("취소 저장에 실패했습니다. 다시 눌러 주세요."); return; }
    setApproval(null);
  };

  const startEdit = () => {
    setDraft({
      hypothesis: showHyp, meaning: showMean,
      antecedent: [...showAnt], replacement: [...showRep], consequence: [...showCon],
      photos: {
        antecedent: [...(showPhotos.antecedent || [])],
        replacement: [...(showPhotos.replacement || [])],
        consequence: [...(showPhotos.consequence || [])],
      },
      visualCards: [...showVisualCardsX],
    });
    setEditing(true);
  };
  const cancelEdit = () => { setEditing(false); setDraft(null); };
  const saveEdit = () => {
    const cleaned = {
      func: bip.func,
      // 칸을 다 지우고 저장하면 빈 문단이 인쇄되지 않도록 기본 문장으로 돌린다
      // 고치지 않은 칸은 저장하지 않는다 → 그 칸은 계속 기본 문안·AI 글을 따라간다 (사진만 넣어도 '직접 고친 글'로 굳지 않게)
      hypothesis: (draft.hypothesis.trim() && draft.hypothesis.trim() !== baseHyp) ? draft.hypothesis.trim() : undefined,
      meaning: (draft.meaning.trim() && draft.meaning.trim() !== baseMean) ? draft.meaning.trim() : undefined,
      // 한 섹션의 항목을 모두 지우고 저장하면 빈칸이 인쇄되지 않도록 기본 문안으로 돌린다
      antecedent: changedList(draft.antecedent, baseAnt),
      replacement: changedList(draft.replacement, baseRep),
      consequence: changedList(draft.consequence, baseCon),
      photos: draft.photos,
      visualCards: draft.visualCards,
      _secs: bip.secondaryFuncs || [],
    };
    // 용량 방어: 저장될 편집본 대략 크기 확인 (사진 base64가 대부분)
    const approxBytes = JSON.stringify(cleaned).length; // UTF-16이지만 base64는 ASCII라 근사치로 충분
    if (approxBytes > 4_000_000) { // 4MB 초과 시 차단 (Supabase 5MB 한계 여유)
      setPhotoErr("사진 용량이 너무 큽니다. 사진 수를 줄인 뒤 다시 저장해 주세요. (현재 약 " + Math.round(approxBytes / 1024 / 1024 * 10) / 10 + "MB)");
      return;
    }
    onUpdateCase && onUpdateCase({ [editKey]: cleaned });
    setEditing(false); setDraft(null); setUndoExp(null);
  };
  const resetEdit = () => {
    if (!window.confirm("전문가용 편집본을 지우고 원래 문안으로 돌릴까요?\n고친 글과 넣은 사진, 고른 시각카드가 모두 지워지며 되돌릴 수 없습니다.")) return;
    const patch = { [editKey]: null };
    if (c[legacyEditKey] && c[legacyEditKey].func === bip.func) patch[legacyEditKey] = null;
    onUpdateCase && onUpdateCase(patch);
    setEditing(false); setDraft(null); setUndoExp(null);
  };
  // 환경(센터↔학교) 또는 기능이 바뀌면 편집 중이던 draft를 폐기 (다른 환경에 잘못 저장 방지)
  useEffect(() => {
    setEditing(false); setDraft(null); setUndoExp(null); setUndoPar(null);
  }, [editKey, bip.func]);
  const setDraftField = (k, v) => setDraft((d) => ({ ...d, [k]: v }));
  const setDraftItem = (k, i, v) => setDraft((d) => ({ ...d, [k]: d[k].map((x, j) => j === i ? v : x) }));
  const addDraftItem = (k) => setDraft((d) => ({ ...d, [k]: [...d[k], ""] }));
  const removeDraftItem = (k, i) => setDraft((d) => ({ ...d, [k]: d[k].filter((_, j) => j !== i) }));
  // 사진 핸들러
  const [photoErr, setPhotoErr] = useState("");
  const addDraftPhotos = async (section, fileList) => {
    setPhotoErr("");
    try {
      const files = Array.from(fileList).slice(0, 6);
      const encoded = [];
      for (const f of files) encoded.push(await storeBipPhoto(await compressImage(f, 1600, 0.88)));
      setDraft((d) => {
        const nextPhotos = { ...d.photos, [section]: [...d.photos[section], ...encoded] };
        // 누적 용량 확인 (사진 base64 합산). 한계 초과면 추가 취소하고 경고
        const approx = JSON.stringify({ ...d, photos: nextPhotos }).length;
        if (approx > 4_000_000) {
          setPhotoErr("사진을 더 추가하면 저장 용량을 초과합니다. 기존 사진을 줄이거나 크기가 작은 사진을 사용해 주세요.");
          return d; // 추가 취소
        }
        return { ...d, photos: nextPhotos };
      });
    } catch (e) {
      setPhotoErr("사진을 추가하지 못했습니다: " + e.message);
    }
  };
  const removeDraftPhoto = (section, i) =>
    setDraft((d) => ({ ...d, photos: { ...d.photos, [section]: d.photos[section].filter((_, j) => j !== i) } }));
  const removeDraftVisualCard = (i) =>
    setDraft((d) => ({ ...d, visualCards: d.visualCards.filter((_, j) => j !== i) }));
  const addDraftVisualCard = (card) =>
    setDraft((d) => ({ ...d, visualCards: [...d.visualCards, card] }));
  const setDraftCardSlotPhoto = (cardIdx, slotIdx, dataUrl) =>
    setDraft((d) => ({
      ...d,
      visualCards: d.visualCards.map((c, ci) => {
        if (ci !== cardIdx) return c;
        const photos = [...(c.photos || [])];
        photos[slotIdx] = dataUrl; // null이면 제거
        return { ...c, photos };
      }),
    }));

  const [copyMsg, setCopyMsg] = useState("");
  const showCopyMsg = (ok) => {
    setCopyMsg(ok ? "✓ 복사했습니다. 붙여넣을 곳에 붙여넣으시면 됩니다." : "복사가 되지 않았습니다. 'PDF'로 저장하시거나 다른 브라우저에서 다시 시도해 주세요.");
    setTimeout(() => setCopyMsg(""), ok ? 2200 : 5000);
  };
  // 전문가용 문서를 내보내기 전에 목표행동이 비어 있으면 한 번 묻는다
  // 내보내기 전 자동 점검: AI 빈칸 "(____)"·"(  )분" 같은 채울 곳, 비어 있는 칸을 위치와 함께 알려 주고 멈춘다
  const BLANK_RE = /\(\s*_{2,}\s*\)|_{3,}|\(\s{2,}\)/;
  const exportProblems = (mode = viewMode) => {
    const out = [];
    const check = (label, text) => { if (!String(text || "").trim()) out.push(`${label}: 내용이 비어 있음`); else if (BLANK_RE.test(text)) out.push(`${label}: 빈칸이 남아 있음`); };
    const checkList = (title, items) => { if (!items || !items.length) out.push(`${title}: 항목이 없음`); (items || []).forEach((t, i) => check(`${title} ${i + 1}번째 항목`, t)); };
    if (mode === "parent") {
      check("왜 이런 행동을 할까요", parentContent.why);
      checkList("미리 예방해요", parentContent.prevent);
      checkList("다른 행동을 가르쳐요", parentContent.teach);
      checkList("이렇게 반응해 주세요", parentContent.respond);
    } else {
      check("1. 기능 가설", showHyp);
      if (String(baseMean || "").trim()) check("1. 행동의 의미", showMean);
      checkList("2. 선행중재", showAnt);
      checkList("3. 대체행동중재", showRep);
      checkList("4. 후속결과중재", showCon);
    }
    return out;
  };
  const passExportCheck = () => {
    const probs = exportProblems();
    if (!probs.length) return true;
    window.alert("PDF·복사 전에 채워야 할 곳이 있습니다.\n\n- " + probs.slice(0, 8).join("\n- ") + (probs.length > 8 ? `\n… 외 ${probs.length - 8}곳` : "") +
      "\n\n" + (viewMode === "parent" ? "부모님용 '✏️ 편집'" : "'✏️ 편집'") + "에서 채운 뒤 다시 눌러 주세요.");
    return false;
  };
  // 점수가 비슷한 2차 기능을 아직 정하지 않았으면 내보내기 전에 한 번 묻는다
  const confirmSecDecided = () => {
    if (!secPending) return true;
    const nm = UNIFIED_FUNC_NAME[secPending].split(" (")[0];
    return window.confirm("2차 기능을 아직 정하지 않았습니다.\n" + nm + " 점수도 1차와 비슷하게 높게 나왔는데, 지금은 1차 중재만 들어가 있습니다.\n\n" +
      "확인을 누르면 1차 중재만으로 계속하고, 취소를 누르면 위 '2차 기능' 칸에서 먼저 정할 수 있습니다.");
  };
  const confirmTargetFilled = () => {
    if (viewMode === "parent" || (c.target || "").trim()) return true;
    return window.confirm("목표행동(표적행동)이 비어 있습니다.\n문서의 표적행동 칸이 빈칸(________)으로 나가고, 가설에는 '도전적 행동'으로 표시됩니다.\n\n그래도 계속할까요?");
  };
  const copyText = () => {
    if (exportLocked) return;
    if (!passExportCheck()) return;
    if (!confirmTargetFilled()) return;
    if (!confirmSecDecided()) return;
    if (viewMode === "parent") {
      const pc = parentContent;
      const nm = displayName(c.name, !!(bip.flags && bip.flags.teen));
      const lines = [
        `[ ${nm} 가정 지원 안내 ]`,
        "",
        ...(() => { const tb = parentTopBox(bip.func, bip.flags, c.target); return [...(tb.beh ? [`${nm}${K(nm, "이", "가")} 보이는 행동: ${tb.beh}`] : []), "집에서 이것만은 꼭", ...tb.lines.map((t, i) => `  ${i + 1}. ${t}`), ""]; })(),
        `🤔 ${nm}${K(nm, "은", "는")} 왜 이런 행동을 할까요?`,
        pc.why,
        "",
        "🌱 미리 예방해요",
        ...pc.prevent.map((t, i) => `${i + 1}. ${t}`),
        "",
        "💬 다른 행동을 가르쳐요",
        ...pc.teach.map((t, i) => `${i + 1}. ${t}`),
        "",
        "🤗 이렇게 반응해 주세요",
        ...pc.respond.map((t, i) => `${i + 1}. ${t}`),
        "",
        "⚠ 안전을 위해",
        ...parentSafetyFor(bip.setting, bip.flags).map((t, i) => `${i + 1}. ${t}`),
        "",
        "검단ABA언어행동연구소",
      ];
      copyToClipboard(lines.join("\n")).then(showCopyMsg);
      return;
    }
    const b2 = { ...bip, hypothesis: showHyp, antecedent: showAnt, replacement: showRep, consequence: showCon, _meaning: showMean };
    const txt = bipToText(b2, c, agg);
    copyToClipboard(txt).then(showCopyMsg);
  };

  const buildHtml = () => {
    const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const tierName = { primary: "1차 기능", secondary: "2차 기능", tertiary: "별도 기능" };
    const fn = (f) => (UNIFIED_FUNC_NAME[f] || f).split(" (")[0];
    const tiers = docTiers(agg, bip);
    const tierNote = docTierNote(tiers, { ...bip, consequence: showCon });
    const li = (arr) => arr.map((t) => `<div class="item">${esc(t)}</div>`).join("");
    // 2차 기능 줄은 작은 제목 아래로 (원장 승인 2026-12-09)
    const liG = (arr) => { const G = groupSecItems(arr); const gr = (gs) => gs.map((g) => `<div style="break-inside:avoid;"><div class="sub2">2차 기능 · ${esc(g.label)}</div>${li(g.items.slice(0, 1).map((x) => x.text))}</div>` + li(g.items.slice(1).map((x) => x.text))).join(""); const pl = UNIFIED_FUNC_NAME[bip.func] ? UNIFIED_FUNC_NAME[bip.func].split(" (")[0] : ""; return li(G.top) + gr(G.first) + (G.first.length && pl && G.main.length ? `<div style="break-inside:avoid;"><div class="sub2">1차 기능 · ${esc(pl)}</div>${li(G.main.slice(0, 1))}</div>` + li(G.main.slice(1)) : li(G.main)) + gr(G.groups); };
    const photoHtml = (arr) => (!arr || !arr.length) ? "" :
      `<div class="photos">${arr.map(photoSrc).filter(Boolean).map((u) => `<img class="photo" src="${u}" />`).join("")}</div>`;
    const title = bip.setting === "school" ? "개별 행동중재계획서 (PBIP)" : "행동중재계획 (BIP)";
    const aiBadge = "";
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(c.name)}_BIP</title>
<style>
*{box-sizing:border-box;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}
@page{size:A4;}
@media print{*{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}}
body{font-family:'맑은 고딕','Malgun Gothic',sans-serif;color:#3A2C30;line-height:1.7;padding:40px;max-width:740px;margin:auto;}
.topbar{height:6px;background:linear-gradient(90deg,#D4728A,#F5A0B1);border-radius:3px;margin-bottom:18px;}
.brandrow{display:flex;align-items:center;gap:14px;margin-bottom:14px;}
.brandrow img{height:68px;width:auto;object-fit:contain;}
.brandrow .bt{font-size:16px;font-weight:700;color:#C4557A;letter-spacing:.5px;}
.brandrow .bs{font-size:15px;font-weight:600;color:#8A5A66;line-height:1.5;}
.infobox{display:flex;flex-wrap:wrap;gap:0;border:1.5px solid #F3C9D5;border-radius:10px;overflow:hidden;margin-bottom:26px;}
.infobox .cell{display:flex;min-width:33.33%;flex:1;}
.infobox .ck{background:#FFF0F3;color:#C4557A;font-weight:700;font-size:12px;padding:10px 12px;min-width:56px;display:flex;align-items:center;}
.infobox .cv{padding:10px 12px;font-size:12.5px;display:flex;align-items:center;flex:1;background:#fff;}
h1{font-size:22px;font-weight:800;letter-spacing:-.5px;color:#3A2C30;margin:0 0 6px;}
.subline{font-size:11.5px;color:#B08A94;letter-spacing:.4px;margin-bottom:26px;padding-bottom:14px;border-bottom:1px solid #F3E3E8;}
.sec{margin-bottom:22px;}
.sec-break{} /* 시각자료를 새 쪽으로 넘기지 않음 — 빈 쪽 줄이기 (2026-12-08) */
.secH{display:flex;align-items:center;gap:10px;background:linear-gradient(90deg,#FFF0F3,#FFF9FA 80%);border-left:4px solid #D4728A;border-radius:0 8px 8px 0;padding:9px 14px;margin-bottom:12px;break-inside:avoid;break-after:avoid;page-break-after:avoid;}
.secH .n{background:#D4728A;color:#fff;min-width:24px;height:24px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;}
.secH .t{font-size:14.5px;font-weight:800;color:#C4557A;}
.sub2{font-size:12px;font-weight:800;color:#7A5A66;border-bottom:1px dashed #E2C6CF;padding-bottom:3px;margin:12px 0 7px;}
@page{margin:14mm 12mm 16mm;@bottom-left{content:"${esc(c.name || "").replace(/"/g, "")} · ${bip.setting === "school" || bip.setting === "pbs" ? "행동중재계획서" : "행동중재계획"}";font-size:8pt;color:#9A8A8F;}@bottom-right{content:counter(page) " / " counter(pages);font-size:8pt;color:#9A8A8F;}}
.item{position:relative;padding:11px 14px 11px 30px;background:#FFFBFC;border:1px solid #F5E4EA;border-radius:9px;font-size:13px;line-height:1.65;margin-bottom:7px;break-inside:avoid;}
.photos{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 4px;}
.photo{width:150px;height:150px;object-fit:cover;border-radius:9px;border:1px solid #F5E4EA;break-inside:avoid;}
.item::before{content:"";position:absolute;left:13px;top:16px;width:7px;height:7px;border-radius:50%;background:#F5A0B1;}
.hyp{background:linear-gradient(135deg,#FFF0F3,#FFF6F8);border:1px solid #F3C9D5;border-radius:10px;padding:15px 17px;font-size:13.5px;line-height:1.7;margin:10px 0;}
.hyp b{color:#C4557A;}
.meta{font-size:13px;margin:6px 0;padding:0 2px;}
.meta b{color:#3A2C30;}
.tier{display:inline-block;background:#D4728A;color:#fff;font-size:11px;padding:2px 10px;border-radius:20px;margin-right:6px;font-weight:600;}
.foot{margin-top:34px;border-top:2px solid #F5A0B1;padding-top:12px;color:#B5A8AD;font-size:10.5px;text-align:center;letter-spacing:.3px;}
</style></head><body>
<div class="topbar"></div>
<div class="brandrow"><img src="${LOGO_PDF_B64}" alt="로고"/><div class="bs">개별화된 데이터 기반 중재 · 언어/행동 통합적 접근</div></div>
<h1>${title}${aiBadge}</h1>
<div class="infobox">
<div class="cell"><div class="ck">대상</div><div class="cv">${esc(c.name)}${(ageOf(c) || c.school) ? " (" + [ageOf(c), c.school].filter(Boolean).join(", ") + ")" : ""}</div></div>
<div class="cell"><div class="ck">환경</div><div class="cv">${bip.setting === "school" ? (c.classType ? `학교 (${c.classType} 학급)` : "학교") : "ABA 센터"}</div></div>
<div class="cell"><div class="ck">중재안 제공일</div><div class="cv">${esc(isoToKr(provideDate))}</div></div>
${childInfoRows(c).map(([k, v]) => `<div class="cell" style="min-width:100%;border-top:1px solid #F3C9D5;"><div class="ck">${esc(k)}</div><div class="cv" style="white-space:pre-wrap;">${esc(v)}</div></div>`).join("")}
</div>

<div class="sec">
<div class="secH"><span class="n">1</span><span class="t">행동의 기능 및 가설</span></div>
<div class="meta"><b>표적행동</b> · ${esc(targetLabel(c.target))}</div>
<div class="meta">${tiers.map((t) => `<span class="tier">${tierName[t.tier]}</span>${fn(t.func)}${t.tier === "primary" ? "" : " — " + esc(FUNC_HYPOTHESIS_SHORT[t.func])}`).join("<br>")}${tierNote ? `<br><span style="color:#9A8A8F">${esc(tierNote)}</span>` : ""}</div>
<div class="hyp"><b>주 기능: ${esc(mainFuncLabel(bip, agg))}</b><br>${esc(showHyp)}</div>
${String(showMean || "").trim() ? `<div class="meta"><b>행동의 의미</b><br>${esc(showMean)}</div>` : ""}
</div>

<div class="sec">
<div class="secH"><span class="n">2</span><span class="t">선행중재 (예방 전략)</span></div>
${liG(showAnt)}
${photoHtml(showPhotos.antecedent)}
</div>

<div class="sec">
<div class="secH"><span class="n">3</span><span class="t">대체행동중재 (교수 전략)</span></div>
${liG(showRep)}
${photoHtml(showPhotos.replacement)}
</div>

<div class="sec">
<div class="secH"><span class="n">4</span><span class="t">후속결과중재 (반응 전략)</span></div>
${liG(showCon)}
${photoHtml(showPhotos.consequence)}
</div>

<div class="sec">
<div class="secH"><span class="n">5</span><span class="t">위기 대처 및 안전</span></div>
${(() => { const cr = crisisSafetyFor(bip.setting, bip.flags).crisis; return `<div style="break-inside:avoid;page-break-inside:avoid;"><div style="font-weight:700;font-size:13px;margin:4px 0 6px;">위기 상황일 때</div>${li(cr.slice(0, 1))}</div>${li(cr.slice(1))}`; })()}
${(() => { const sf = crisisSafetyFor(bip.setting, bip.flags).safety; return `<div style="break-inside:avoid;page-break-inside:avoid;"><div style="font-weight:700;font-size:13px;margin:12px 0 6px;">안전 수칙</div>${li(sf.slice(0, 1))}</div>${li(sf.slice(1))}`; })()}
</div>

${showVisualCardsX.length ? `<div class="sec sec-break">
<div class="secH"><span class="n">6</span><span class="t">시각지원 자료 (인쇄용)</span></div>
${showVisualCardsX.map((card) => visualCardToHtml(card, esc, "expert")).join("")}
</div>` : ""}

<div class="sec" style="break-inside:avoid;">
<div class="secH"><span class="n">${showVisualCardsX.length ? 7 : 6}</span><span class="t">기록과 재검토</span></div>
${REVIEW_ROWS.map(([k, ex]) => `<div class="item">${esc(k)}: ${k === "목표" ? esc(ex) : `________________ ${esc(ex)}`}</div>`).join("")}
${PRINT_FOOT}
</div>
</body></html>`;
  };

  const buildParentHtml = () => {
    const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const nm = displayName(c.name, !!(bip.flags && bip.flags.teen));
    const pc = parentContent;
    const pPhotoHtml = (arr) => (!arr || !arr.length) ? "" :
      `<div class="pphotos">${arr.map(photoSrc).filter(Boolean).map((u) => `<img class="pphoto" src="${u}" />`).join("")}</div>`;
    const listBlock = (emoji, title, items, accent, bg, photoArr) => `
<div class="pblock" style="break-inside:auto;">
  ${(() => { const it = (t, i) => `<div class="pitem" style="background:${bg}"><span class="pn" style="color:${accent}">${i + 1}</span><span>${esc(t)}</span></div>`;
    return `<div style="break-inside:avoid;"><div class="ph">${emoji ? `<span class="pe">${emoji}</span>` : ""}<span class="pt" style="color:${accent}">${esc(title)}</span></div>${items.slice(0, 1).map(it).join("")}</div>` + items.slice(1).map((t, i) => it(t, i + 1)).join(""); })()}
  ${pPhotoHtml(photoArr)}
</div>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(c.name)}_가정지원안내</title>
<style>
*{box-sizing:border-box;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}
@page{size:A4;}
@media print{*{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;}}
body{font-family:'맑은 고딕','Malgun Gothic',sans-serif;color:#3A2C30;line-height:1.7;padding:40px;max-width:720px;margin:auto;}
.topbar{height:6px;background:linear-gradient(90deg,#D4728A,#F5A0B1);border-radius:3px;margin-bottom:18px;}
.brandrow{display:flex;align-items:center;gap:14px;margin-bottom:14px;}
.brandrow img{height:68px;width:auto;object-fit:contain;}
.brandrow .bt{font-size:16px;font-weight:700;color:#C4557A;letter-spacing:.5px;}
.brandrow .bs{font-size:15px;font-weight:600;color:#8A5A66;line-height:1.5;}
h1{font-size:21px;font-weight:800;color:#3A2C30;margin:0 0 4px;}
.intro{font-size:12.5px;color:#9A7A82;background:#FFF9FA;border-radius:10px;padding:11px 14px;margin:14px 0 22px;line-height:1.7;}
.pblock{margin-bottom:20px;break-inside:avoid;}
.ph{display:flex;align-items:center;gap:8px;margin-bottom:10px;}
.pe{font-size:20px;}
.pt{font-size:15.5px;font-weight:800;}
.pdesc{font-size:14.5px;line-height:1.85;border-radius:12px;padding:15px 17px;}
.pitem{display:flex;gap:11px;font-size:14.5px;line-height:1.75;border-radius:12px;padding:13px 15px;margin-bottom:8px;break-inside:avoid;}
.pn{flex-shrink:0;font-weight:800;}
.pphotos{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;}
.pphoto{width:150px;height:150px;object-fit:cover;border-radius:10px;border:1px solid #EADFE2;break-inside:avoid;}
.sec-break{height:0;} /* 2026-12-08 새 쪽으로 넘기지 않음 */
.foot{margin-top:32px;border-top:2px solid #F5A0B1;padding-top:12px;color:#B5A8AD;font-size:10.5px;text-align:center;}
.topbox{border:2px solid #E7A3B4;border-radius:12px;padding:13px 16px;background:#FFF6F8;margin:-8px 0 22px;font-size:14px;line-height:1.75;break-inside:avoid;}
.topbox b{color:#B24E68;}
.topbox ol{margin:6px 0 0 20px;padding:0;}
@page{margin:14mm 12mm 16mm;@bottom-left{content:"${esc(c.name || "").replace(/"/g, "")} · 가정 지원 안내";font-size:8pt;color:#9A8A8F;}@bottom-right{content:counter(page) " / " counter(pages);font-size:8pt;color:#9A8A8F;}}
</style></head><body>
<div class="topbar"></div>
<div class="brandrow"><img src="${LOGO_PDF_B64}" alt="로고"/><div class="bs"></div></div>
<h1>${esc(nm)} 가정 지원 안내</h1>
<div class="intro">${bip.setting === "school" || bip.setting === "pbs" ? "학교" : "센터"}에서 세운 행동지원 계획 가운데 집에서 함께해 주시면 좋은 내용을 정리했습니다.</div>
${(() => { const tb = parentTopBox(bip.func, bip.flags, c.target); return `<div class="topbox">${tb.beh ? `<div><b>${esc(nm)}${K(nm, "이", "가")} 보이는 행동</b> · ${esc(tb.beh)}</div>` : ""}<div style="margin-top:${tb.beh ? 8 : 0}px"><b>집에서 이것만은 꼭</b></div><ol>${tb.lines.map((t) => `<li>${esc(t)}</li>`).join("")}</ol></div>`; })()}
<div class="pblock">
  <div class="ph"><span class="pt" style="color:#D4728A">${esc(nm)}${K(nm, "은", "는")} 왜 이런 행동을 할까요?</span></div>
  <div class="pdesc" style="background:#FFF0F3">${esc(pc.why)}</div>
</div>
${listBlock("", "미리 예방해요", pc.prevent, "#5C9A72", "#F0F7F1", parentPhotos.prevent)}
${listBlock("", "다른 행동을 가르쳐요", pc.teach, "#5B7BB5", "#EEF3FB", parentPhotos.teach)}
${listBlock("", "이렇게 반응해 주세요", pc.respond, "#C99A4B", "#FFF6EC", parentPhotos.respond)}
${listBlock("", "안전을 위해", parentSafetyFor(bip.setting, bip.flags), "#C4557A", "#FFF0F3", null)}
${showVisualCards.length ? `<div class="sec-break"></div>
<div class="pblock" style="break-inside:auto;"><div class="ph" style="break-after:avoid;"><span class="pt" style="color:#D4728A">집에서 함께 쓰는 자료</span></div>
<div style="font-size:12px;color:#9A7A82;margin:-4px 0 12px;">${bip.flags && bip.flags.teen ? "아래 카드를 출력해서 자녀와 쓰는 방법을 함께 정해 보세요." : "아래 카드를 출력해서 아이와 함께 사용해 보세요."}</div>
${cardsWithFootHtml(showVisualCards, esc, "parent")}
</div>` : ""}
${showVisualCards.length ? "" : `<div class="foot">© 검단ABA언어행동연구소 (민다혜). All rights reserved.</div>`}
</body></html>`;
  };

  const [printWarn, setPrintWarn] = useState(false);
  const doPrint = async () => {
    if (exportLocked) return;
    if (!passExportCheck()) return;
    if (!confirmTargetFilled()) return;
    if (!confirmSecDecided()) return;
    setPrintWarn(false);
    const w = window.open("", "_blank"); // 누른 순간에 창을 열어야 팝업 차단에 걸리지 않는다
    if (!w) { setPrintWarn(true); return; }
    // 보관함 사진은 임시 주소를 먼저 받아 온 뒤 문서를 쓴다
    const refs = collectPhotoRefs(viewMode === "parent" ? [parentPhotos, showVisualCards] : [showPhotos, showVisualCardsX]);
    if (refs.length) {
      try { w.document.write("<p style='font-family:sans-serif;padding:40px;color:#888'>사진을 불러오는 중…</p>"); } catch (e) {}
      await resolvePhotoRefs(refs);
      try { if (w.document.open) w.document.open(); } catch (e) {}
    }
    try {
      w.document.write(viewMode === "parent" ? buildParentHtml() : buildHtml());
      w.document.close();
    } catch (e) { return; } // 기다리는 동안 창을 닫은 경우
    // 로고·사진이 다 뜬 뒤에 인쇄 (느린 아이패드에서 사진이 빠진 PDF가 되지 않게, 최대 6초 기다림)
    let printed = false;
    const go = () => { if (printed) return; printed = true; setTimeout(() => { try { w.print(); } catch (e) {} }, 250); };
    try {
      const imgs = Array.from(w.document.images || []).filter((im) => !im.complete);
      if (!imgs.length) go();
      else {
        let left = imgs.length;
        const one = () => { left -= 1; if (left <= 0) go(); };
        imgs.forEach((im) => { im.addEventListener("load", one); im.addEventListener("error", one); });
        setTimeout(go, 6000);
      }
    } catch (e) { setTimeout(go, 400); }
  };

  const runAI = async () => {
    if (!BIP_WRITE_AI_ON) return; // AI 글쓰기는 꺼 둠 (2026-12-01)
    // 정보가 부실하면 AI가 일반론만 뱉으므로, 실행 전 안내한다.
    const filled = [
      (c.behaviorDetail || "").trim(),
      (c.likes || "").trim(),
      (c.comm || "").trim(),
      (c.triggers || "").trim(),
      (c.records && c.records.length) ? "rec" : "",
    ].filter(Boolean).length;
    if (filled <= 1) {
      const missing = [
        !(c.behaviorDetail || "").trim() && "행동의 구체적 모습",
        !(c.likes || "").trim() && "좋아하는 것(강화제)",
        !(c.comm || "").trim() && "의사소통 수준",
        !(c.triggers || "").trim() && "심해지는·진정되는 상황",
        !(c.records && c.records.length) && "ABC 관찰기록",
      ].filter(Boolean);
      const ok = window.confirm(
        "이 아이에 대한 정보가 거의 비어 있어요.\n" +
        "이대로 AI를 돌리면 어느 아이에게나 해당하는 '일반적인' 중재가 나옵니다.\n\n" +
        "채우면 훨씬 정확해지는 항목:\n· " + missing.join("\n· ") +
        "\n\n그래도 지금 바로 진행할까요?\n(취소를 누르고 케이스 정보를 채운 뒤 다시 실행하는 걸 권장해요)"
      );
      if (!ok) return;
    }
    setAiState("loading"); setAiErr(""); setUndoExp(null);
    try {
      const result = await enhanceBIPWithAI(bip, c);
      result._secs = bip.secondaryFuncs || [];
      setAiBip(result);
      setAiState("done");
    } catch (e) {
      setAiErr(e.message || "AI 생성 중 문제가 발생했어요. 다시 시도해 주세요.");
      setAiState("error");
    }
  };

  const clearAI = () => {
    if (!window.confirm("AI가 만든 중재안을 지우고 기본 문안으로 돌릴까요?\n" + (BIP_WRITE_AI_ON ? "다시 보려면 AI 생성을 새로 하셔야 합니다." : "지금은 AI가 꺼져 있어, 지운 뒤에는 다시 만들 수 없습니다."))) return;
    setAiBip(null); setAiState("idle"); setAiErr(""); };

  return (
    <div style={{ background: "#fff", borderRadius: 16, padding: 22, boxShadow: "0 2px 12px rgba(212,114,138,0.06)" }}>
      {/* 전문가용 ↔ 부모님용 토글 */}
      <div style={{ display: "flex", background: PKL, borderRadius: 10, padding: 4, marginBottom: 12 }}>
        <button onClick={() => setViewMode("expert")} style={{ flex: 1, padding: "8px 12px", fontSize: 13, fontWeight: 700, border: "none", borderRadius: 7, cursor: "pointer", background: viewMode === "expert" ? "#fff" : "transparent", color: viewMode === "expert" ? PKD : MUTE, boxShadow: viewMode === "expert" ? "0 1px 4px rgba(0,0,0,0.08)" : "none" }}>👩‍⚕️ 전문가용</button>
        <button onClick={() => setViewMode("parent")} style={{ flex: 1, padding: "8px 12px", fontSize: 13, fontWeight: 700, border: "none", borderRadius: 7, cursor: "pointer", background: viewMode === "parent" ? "#fff" : "transparent", color: viewMode === "parent" ? PKD : MUTE, boxShadow: viewMode === "parent" ? "0 1px 4px rgba(0,0,0,0.08)" : "none" }}>👨‍👩‍👧 부모님용</button>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginBottom: 4 }}>
        {viewMode === "expert" && !editing && !readOnly && (
          <button onClick={startEdit} disabled={aiState === "loading"} title={aiState === "loading" ? "AI 작성이 끝난 뒤 편집할 수 있습니다" : "편집"}
            style={{ ...btnGhost, padding: "6px 12px", fontSize: 12, opacity: aiState === "loading" ? 0.5 : 1 }}>✏️ 편집</button>
        )}
        {viewMode === "expert" && editing && (
          <>
            <button onClick={cancelEdit} style={{ ...btnGhost, padding: "6px 12px", fontSize: 12 }}>취소</button>
            <button onClick={saveEdit} style={{ ...btnPrimary, padding: "6px 12px", fontSize: 12 }}>✓ 저장</button>
          </>
        )}
        {!editing && <button onClick={copyText} disabled={exportLocked} title={blankTarget ? "표적행동을 적어 주세요" : exportLocked ? "원장님 확인 후에 쓸 수 있습니다" : "복사"} style={{ ...btnGhost, padding: "6px 12px", fontSize: 12, opacity: exportLocked ? 0.45 : 1, cursor: exportLocked ? "not-allowed" : "pointer" }}>📋 복사</button>}
        {!editing && <button onClick={doPrint} disabled={exportLocked} title={blankTarget ? "표적행동을 적어 주세요" : exportLocked ? "원장님 확인 후에 쓸 수 있습니다" : "PDF 저장"} style={{ ...btnPrimary, padding: "6px 12px", fontSize: 12, opacity: exportLocked ? 0.45 : 1, cursor: exportLocked ? "not-allowed" : "pointer" }}>📄 PDF 저장</button>}
      </div>
      {blankTarget && !editing && (
        <div style={{ background: "#FFF6EC", border: "1px solid #F0D3A8", borderRadius: 8, padding: "8px 12px", marginBottom: 8, fontSize: 12, color: "#8A5A1E" }}>
          표적행동이 비어 있어 PDF 저장·복사가 잠겨 있습니다. 아동 정보 수정에서 표적행동을 적어 주세요.
        </div>
      )}
      {/* 선생님 화면: 확인 상태 안내 */}
      {needsApproval && !editing && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: approved ? "#EEF7EE" : "#FFF6EC", border: `1px solid ${approved ? "#BFE0BF" : "#F0D3A8"}`, borderRadius: 8, padding: "8px 12px", marginBottom: 8, fontSize: 12, color: approved ? "#3E7A3E" : "#8A5A1E", lineHeight: 1.6 }}>
          <span style={{ flex: 1, minWidth: 180 }}>
            {approvalState === "loading" ? "원장님 확인 상태를 불러오는 중…"
              : approved ? (blankTarget ? "✓ 원장님이 확인한 내용입니다. 표적행동을 적은 뒤에 PDF 저장·복사를 할 수 있습니다." : "✓ 원장님이 확인한 내용입니다. PDF 저장·복사를 할 수 있습니다.")
              : (approval && approval.hash ? "원장님 확인 뒤 내용이 바뀌어 다시 확인이 필요합니다. 원장님께 확인을 요청해 주세요."
                : "원장님 확인 전이라 PDF 저장·복사가 잠겨 있습니다. 원장님께 확인을 요청해 주세요.")}
          </span>
          {!approved && approvalState === "ready" && (request && request.hash === approvalSig
            ? <span style={{ fontSize: 11, color: "#8A5A1E" }}>확인 요청함 ({new Date(request.at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })})</span>
            : <button onClick={sendRequest} disabled={approvalBusy || (exportProblems("expert").length + exportProblems("parent").length) > 0} title={(exportProblems("expert").length + exportProblems("parent").length) ? "전문가용·부모님용의 빈칸을 먼저 채워 주세요" : "원장님께 확인 요청"} style={{ ...btnPrimary, padding: "5px 12px", fontSize: 12, opacity: (exportProblems("expert").length + exportProblems("parent").length) ? 0.5 : 1 }}>{approvalBusy ? "보내는 중…" : "원장님께 확인 요청"}</button>)}
          {!approved && approvalState !== "loading" && <button onClick={loadApproval} style={{ fontSize: 11, color: "#8A5A1E", background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>↻ 다시 확인</button>}
        </div>
      )}
      {/* 원장 화면(선생님 케이스 열람): 확인 버튼 */}
      {isAdmin && readOnly && !editing && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "#F4F0FA", border: "1px solid #D8CCEB", borderRadius: 8, padding: "8px 12px", marginBottom: 8, fontSize: 12, color: "#5B4A80", lineHeight: 1.6 }}>
          <span style={{ flex: 1, minWidth: 180 }}>
            {approvalState === "loading" ? "확인 상태를 불러오는 중…"
              : aiOnlyOnScreen ? (secOnlyOnScreen
                ? "원장님 화면에서만 2차 기능을 바꾼 상태라 확인할 수 없습니다. 페이지를 새로 열어 선생님이 저장한 내용으로 확인해 주세요. (2차 기능은 선생님께 바꾸도록 알려 주세요)"
                : "원장님 화면에서만 만든 AI 결과가 보이는 중이라 확인할 수 없습니다. 페이지를 새로 열어 선생님이 저장한 내용으로 확인해 주세요.")
              : approved ? (blankTarget ? "✓ 확인 완료 — 다만 표적행동이 비어 있어, 표적행동을 적기 전에는 PDF 저장·복사가 잠겨 있습니다." : "✓ 확인 완료 — 선생님이 이 내용으로 PDF 저장·복사를 할 수 있습니다. (전문가용·부모님용 모두)")
              : (approval && approval.hash ? "확인한 뒤 내용이 바뀌었습니다. 지금 내용을 다시 확인해 주세요." : "선생님 BIP — 아직 확인 전입니다. 전문가용·부모님용을 읽어 보신 뒤 확인을 눌러 주세요.")}
            {approvalState === "ready" && !aiOnlyOnScreen && !approved && <><br /><span style={{ fontSize: 11.5 }}>노란색 <b>[바뀜]</b>은 지금 원장님 기본 문안과 다른 문장(AI 글·선생님 수정·예전 문안), 줄 그은 <b>[빠짐]</b>은 들어 있지 않은 기본 항목입니다. 흐린 문장은 기본 문안 그대로입니다.</span></>}
          </span>
          {approvalState === "ready" && !aiOnlyOnScreen && !approved && (
            <button onClick={approveNow} disabled={approvalBusy} style={{ ...btnPrimary, padding: "5px 12px", fontSize: 12 }}>{approvalBusy ? "저장 중…" : "✓ 이 내용으로 확인"}</button>
          )}
          {approvalState === "ready" && approved && (
            <button onClick={revokeApproval} disabled={approvalBusy} style={{ fontSize: 11, color: MUTE, background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>확인 취소</button>
          )}
        </div>
      )}
      {copyMsg && <div style={{ textAlign: "right", fontSize: 11.5, color: copyMsg.startsWith("✓") ? "#5E9E5D" : "#D85A5A", marginBottom: 6 }}>{copyMsg}</div>}
      {viewMode === "expert" && !editing && (
        <TextSourceBar source={expSource} parts="2~4번 중재" hasEdit={hasExtraE} readOnly={readOnly}
          onApplyAi={usingAi && expTextEdited ? applyExpertAi : null} onUndo={undoExp ? undoExpertAi : null} onReset={savedEdit ? resetEdit : null} secOff={expEditSecOff} />
      )}
      {editing && photoErr && (
        <div style={{ background: "#FFF0F0", border: "1px solid #F0B0B0", borderRadius: 8, padding: "7px 12px", marginBottom: 8, fontSize: 12, color: "#C04040" }}>{photoErr}</div>
      )}
      {printWarn && (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 8, background: "#FFF0F0", border: "1px solid #F0B0B0", borderRadius: 10, padding: "10px 12px", marginBottom: 10, fontSize: 12.5, color: "#C04040", lineHeight: 1.6 }}>
          <span style={{ flexShrink: 0 }}>⚠️</span>
          <span>팝업이 차단되어 새 창을 열 수 없어요. 주소창 오른쪽의 팝업 차단 아이콘에서 <b>이 사이트 팝업 허용</b>을 선택한 뒤 다시 눌러 주세요.</span>
          <button onClick={() => setPrintWarn(false)} style={{ marginLeft: "auto", flexShrink: 0, background: "none", border: "none", color: "#C04040", cursor: "pointer", fontSize: 14 }}>✕</button>
        </div>
      )}
      {/* 대상 정보 표 */}
      <div style={{ border: `1px solid ${PKL}`, borderRadius: 10, overflow: "hidden", marginBottom: 12, marginTop: 6 }}>
        <InfoRow label="대상" value={`${c.name}${(ageOf(c)||c.school)? " ("+[ageOf(c),c.school].filter(Boolean).join(", ")+")":""}`} />
        <InfoRow label="환경" value={bip.setting === "school" ? (c.classType ? `학교 (${c.classType} 학급)` : "학교") : "ABA 센터"} />
        {viewMode === "expert" && childInfoRows(c).map(([k, v]) => <InfoRow key={k} label={k} value={<span style={{ whiteSpace: "pre-wrap" }}>{v}</span>} />)}
        <InfoRow label="제공일" last value={
          <input type="date" value={provideDate} disabled={readOnly}
            onChange={(e) => changeProvideDate(e.target.value)}
            style={{ border: `1px solid ${PKL}`, borderRadius: 7, padding: "4px 8px", fontSize: 12.5, color: INK, fontFamily: "inherit", background: "#fff" }}
            onFocus={(e) => (e.target.style.borderColor = PK)}
            onBlur={(e) => (e.target.style.borderColor = PKL)}
          />
        } />
      </div>

      <div style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, fontWeight: 700, color: bip.setting === "school" ? "#5B7BB5" : PKD, background: bip.setting === "school" ? "#EEF3FB" : PKL, padding: "5px 11px", borderRadius: 20, marginBottom: 16 }}>
        {bip.setting === "school" ? "🏫 학교(PBS) 맞춤 — 개별교수 제약 반영" : "🏛 센터(ABA) 맞춤"}
      </div>

      {viewMode === "parent" ? (
        <>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 6, marginBottom: 8 }}>
          {!pEditing && !readOnly && <button onClick={startPEdit} disabled={parentAiState === "loading"} style={{ ...btnGhost, padding: "6px 12px", fontSize: 12, opacity: parentAiState === "loading" ? 0.5 : 1 }}>✏️ 편집</button>}
          {pEditing && <button onClick={cancelPEdit} style={{ ...btnGhost, padding: "6px 12px", fontSize: 12 }}>취소</button>}
          {pEditing && <button onClick={savePEdit} style={{ ...btnPrimary, padding: "6px 12px", fontSize: 12 }}>✓ 저장</button>}
        </div>
        {!pEditing && (
          <TextSourceBar source={pSource} parts="부모님 안내" hasEdit={hasExtraP} readOnly={readOnly}
            onApplyAi={parentAi && pTextEdited ? applyParentAi : null} onUndo={undoPar ? undoParentAi : null} onReset={savedParent ? resetPEdit : null} secOff={pEditSecOff} />
        )}
        {pEditing && pErr && (
          <div style={{ background: "#FFF0F0", border: "1px solid #F0B0B0", borderRadius: 8, padding: "7px 12px", marginBottom: 8, fontSize: 12, color: "#C04040" }}>{pErr}</div>
        )}
        <ParentView topBox={parentTopBox(bip.func, bip.flags, c.target)} school={bip.setting === "school"} flags={bip.flags} reviewBase={reviewMode ? parentBipFor(bip.func, bip.setting, bip.secondaryFuncs, bip.flags) : null} content={parentContent} childName={c.name}
          visualCards={showVisualCards} draftVisualCards={pDraft?.visualCards} onRemoveCard={removePVisualCard} onAddCard={addPVisualCard} onSlotPhoto={setPCardSlotPhoto}
          editing={pEditing} draft={pDraft} photos={parentPhotos}
          onField={setPField} onItem={setPItem} onAddItem={addPItem} onRemoveItem={removePItem}
          onAddPhotos={addPPhotos} onRemovePhoto={removePPhoto} />
        {/* 열람 전용(남의 케이스)에서는 AI 생성을 숨김: 저장도 안 되고 비용만 듦 */}
        <div style={{ marginTop: 16, borderTop: `1px dashed ${PKL}`, paddingTop: 16, display: (readOnly || (!BIP_WRITE_AI_ON && !parentAi && !parentAiStale)) ? "none" : undefined }}>
          {!BIP_WRITE_AI_ON && parentAiStale && (
            <div style={{ padding: "8px 12px", background: "#FFF6E9", border: "1px solid #F0D9A8", borderRadius: 8, fontSize: 12, color: "#8A6D3B", lineHeight: 1.6 }}>
              예전 AI 안내는 지금 2차 기능과 맞지 않아 쓰지 않고, 기본 문안을 보여 드립니다. (AI 글쓰기가 꺼져 있어 다시 만들 수는 없습니다. 2차 기능을 예전대로 돌리면 다시 보입니다.)
            </div>
          )}
          {BIP_WRITE_AI_ON && parentAiStale && parentAiState !== "loading" && (
            <div style={{ marginBottom: 8, padding: "8px 12px", background: "#FFF6E9", border: "1px solid #F0D9A8", borderRadius: 8, fontSize: 12, color: "#8A6D3B", lineHeight: 1.6 }}>
              예전 AI 안내는 지금 2차 기능과 맞지 않아 쓰지 않고 있습니다. 다시 만들어 주세요.
            </div>
          )}
          {BIP_WRITE_AI_ON && !parentAi && (
            <>
              <button onClick={runParentAI} disabled={parentAiState === "loading" || pEditing} style={{ ...btnPrimary, width: "100%", opacity: (parentAiState === "loading" || pEditing) ? 0.6 : 1 }}>
                {parentAiState === "loading" ? "✨ AI가 이 아이 맞게 쓰는 중..." : "✨ AI로 우리 아이 맞춤 안내 만들기"}
              </button>
              <div style={{ fontSize: 11, color: MUTE, textAlign: "center", marginTop: 8, lineHeight: 1.5 }}>
                위 기본 안내는 즉시 제공돼요. AI 맞춤은 눌렀을 때만, 이 아이의 기록·정보를 반영해 더 자연스럽게 써줍니다.
              </div>
            </>
          )}
          {parentAiState === "loading" && <AiProgress typical={30} />}
          {parentAiState === "error" && (
            <div style={{ marginTop: 10, padding: "10px 14px", background: "#FFF0F0", border: "1px solid #F0B0B0", borderRadius: 10, fontSize: 12.5, color: "#C04040" }}>{parentAiErr}</div>
          )}
          {parentAi && (
            <div style={{ padding: "12px 14px", background: "#F5F0FA", border: "1px solid #D9C9F0", borderRadius: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 15 }}>✨</span>
                <span style={{ fontWeight: 700, fontSize: 14, color: "#6B5B8A" }}>AI 맞춤 안내가 만들어져 있어요</span>
                {BIP_WRITE_AI_ON && <button onClick={runParentAI} disabled={parentAiState === "loading" || pEditing} style={{ marginLeft: "auto", fontSize: 11, color: "#8A6FB0", background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>{parentAiState === "loading" ? "쓰는 중..." : "↻ 다시"}</button>}
                <button onClick={clearParentAI} style={{ marginLeft: BIP_WRITE_AI_ON ? undefined : "auto", fontSize: 11, color: MUTE, background: "none", border: "none", cursor: "pointer" }}>기본으로</button>
              </div>
              {pTextEdited && (
                <div style={{ fontSize: 11, color: "#8A6FB0", marginTop: 8, lineHeight: 1.6 }}>
                  지금 화면·PDF·복사에는 <b>직접 고친 글</b>이 쓰이고 있습니다. AI 글을 쓰려면 위쪽 노란 줄의 <b>"✨ AI 글로 바꾸기"</b>를 누르세요.
                </div>
              )}
              {!pTextEdited && parentAi._safetyDropped > 0 && (
                <div style={{ fontSize: 11, color: "#A0602E", marginTop: 8, lineHeight: 1.6 }}>
                  ⚠ AI가 쓴 문장 중 몸으로 막거나 위기 대처를 정한 {parentAi._safetyDropped}개는 뺐습니다. 안전 안내는 고정 문구를 따릅니다.
                </div>
              )}
              {!pTextEdited && parentAi._filled && parentAi._filled.length > 0 && (
                <div style={{ fontSize: 11, color: "#A0602E", marginTop: 8, lineHeight: 1.6 }}>
                  ⚠ AI 응답이 끊기거나 쓸 수 없는 내용이라 <b>{parentAi._filled.map((k) => ({ why: "왜 이런 행동을 할까요", prevent: "미리 예방해요", teach: "다른 행동을 가르쳐요", respond: "이렇게 반응해 주세요" }[k])).join(", ")}</b> 부분은 기본 문안으로 채웠습니다.{BIP_WRITE_AI_ON ? ' "↻ 다시"를 누르면 새로 만듭니다.' : ""}
                </div>
              )}
            </div>
          )}
        </div>
        </>
      ) : (
      <>
      <BIPBlock num="1" title="행동의 기능 및 가설" accent>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: INK, marginBottom: 5 }}>표적행동 (도전적 행동)</div>
          <div style={{ padding: "10px 12px", background: "#FFF9FA", borderRadius: 8, fontSize: 13, lineHeight: 1.6 }}>
            {targetLabel(c.target, "(목표행동을 입력해 주세요)")}
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: INK, marginBottom: 6 }}>기능 가설</div>
          <div style={{ display: "grid", gap: 8 }}>
            {docTiers(agg, bip).map((t) => (
              <div key={t.func} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                <span style={{ flexShrink: 0, fontSize: 10.5, fontWeight: 700, color: "#fff", background: TIER_COLOR[t.tier], padding: "3px 9px", borderRadius: 10, minWidth: 58, textAlign: "center", marginTop: 1 }}>
                  {TIER_LABEL[t.tier]}
                </span>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                  <b style={{ color: PKD }}>{UNIFIED_FUNC_NAME[t.func].split(" (")[0]}</b>
                  {t.tier === "primary" ? null : <>{" — "}{FUNC_HYPOTHESIS_SHORT[t.func]}</>}
                </div>
              </div>
            ))}
          </div>
          {docTierNote(docTiers(agg, bip), { ...bip, consequence: showCon }) && <div style={{ fontSize: 11.5, color: MUTE, marginTop: 6 }}>{docTierNote(docTiers(agg, bip), { ...bip, consequence: showCon })}</div>}
        </div>

        <div style={{ padding: "12px 14px", background: PKL, borderRadius: 10, fontSize: 13.5, lineHeight: 1.7, marginBottom: 12 }}>
          <span style={{ fontWeight: 700, color: PKD }}>주 기능: {mainFuncLabel(bip, agg)}</span><br />
          {editing
            ? <div style={{ marginTop: 6 }}><EditableText value={draft.hypothesis} onChange={(v) => setDraftField("hypothesis", v)} /></div>
            : (reviewMode && showHyp !== baseHyp ? <span style={{ background: "#FFF4C2", borderRadius: 4 }}><b style={{ fontSize: 10.5, color: "#8A6D1E", marginRight: 4 }}>[바뀜]</b>{showHyp}</span> : showHyp)}
        </div>

        {(editing || String(showMean || "").trim()) && <div>
          <div style={{ fontSize: 12, fontWeight: 700, color: INK, marginBottom: 5 }}>행동의 의미</div>
          {editing
            ? <EditableText value={draft.meaning} onChange={(v) => setDraftField("meaning", v)} />
            : <div style={{ fontSize: 13, lineHeight: 1.7, color: INK, ...(reviewMode && showMean !== baseMean ? { background: "#FFF4C2", borderRadius: 6, padding: "4px 6px" } : {}) }}>{reviewMode && showMean !== baseMean && <b style={{ fontSize: 10.5, color: "#8A6D1E", marginRight: 4 }}>[바뀜]</b>}{showMean}</div>}
        </div>}
      </BIPBlock>

      <BIPBlock num="2" title="선행중재 (예방 전략)">
        {editing
          ? <EditableList items={draft.antecedent} onChange={(i, v) => setDraftItem("antecedent", i, v)} onAdd={() => addDraftItem("antecedent")} onRemove={(i) => removeDraftItem("antecedent", i)} />
          : <BulletList primary={UNIFIED_FUNC_NAME[bip.func] ? UNIFIED_FUNC_NAME[bip.func].split(" (")[0] : ""} items={showAnt} base={reviewMode ? bip.antecedent : null} />}
        {editing
          ? <PhotoEditor photos={draft.photos.antecedent} onAdd={(fl) => addDraftPhotos("antecedent", fl)} onRemove={(i) => removeDraftPhoto("antecedent", i)} />
          : <PhotoStrip photos={showPhotos.antecedent} />}
      </BIPBlock>

      <BIPBlock num="3" title="대체행동중재 (교수 전략)">
        {editing
          ? <EditableList items={draft.replacement} onChange={(i, v) => setDraftItem("replacement", i, v)} onAdd={() => addDraftItem("replacement")} onRemove={(i) => removeDraftItem("replacement", i)} />
          : <BulletList primary={UNIFIED_FUNC_NAME[bip.func] ? UNIFIED_FUNC_NAME[bip.func].split(" (")[0] : ""} items={showRep} base={reviewMode ? bip.replacement : null} />}
        {editing
          ? <PhotoEditor photos={draft.photos.replacement} onAdd={(fl) => addDraftPhotos("replacement", fl)} onRemove={(i) => removeDraftPhoto("replacement", i)} />
          : <PhotoStrip photos={showPhotos.replacement} />}
      </BIPBlock>

      <BIPBlock num="4" title="후속결과중재 (반응 전략)">
        {editing
          ? <EditableList items={draft.consequence} onChange={(i, v) => setDraftItem("consequence", i, v)} onAdd={() => addDraftItem("consequence")} onRemove={(i) => removeDraftItem("consequence", i)} />
          : <BulletList primary={UNIFIED_FUNC_NAME[bip.func] ? UNIFIED_FUNC_NAME[bip.func].split(" (")[0] : ""} items={showCon} base={reviewMode ? bip.consequence : null} />}
        {editing
          ? <PhotoEditor photos={draft.photos.consequence} onAdd={(fl) => addDraftPhotos("consequence", fl)} onRemove={(i) => removeDraftPhoto("consequence", i)} />
          : <PhotoStrip photos={showPhotos.consequence} />}
      </BIPBlock>

      <BIPBlock num="5" title="위기 대처 및 안전">
        <div style={{ fontSize: 12, color: MUTE, marginBottom: 8, lineHeight: 1.6 }}>고정 문구입니다. AI가 바꾸지 않고 모든 BIP에 그대로 들어갑니다.</div>
        <div style={{ fontWeight: 700, fontSize: 13, margin: "2px 0 6px" }}>위기 상황일 때</div>
        <BulletList items={crisisSafetyFor(bip.setting, bip.flags).crisis} />
        <div style={{ fontWeight: 700, fontSize: 13, margin: "12px 0 6px" }}>안전 수칙</div>
        <BulletList items={crisisSafetyFor(bip.setting, bip.flags).safety} />
      </BIPBlock>

      <BIPBlock num="6" title="시각지원 자료 (인쇄용)">
        <div style={{ fontSize: 12, color: MUTE, marginBottom: 12, lineHeight: 1.6 }}>
          {editing
            ? "필요없는 카드는 × 버튼으로 뺄 수 있어요."
            : `이 기능에 맞춰 자동 생성된 시각카드입니다. 화면 그대로 인쇄해 ${bip.setting === "school" ? "교실" : "치료실"}·가정에서 사용할 수 있습니다.`}
        </div>
        <div style={{ display: "grid", gap: 12 }}>
          {editing
            ? (draft.visualCards || []).map((card, i) => (
                <EditableVisualCard key={i} card={card} cardIndex={i} onRemove={removeDraftVisualCard} onSlotPhoto={setDraftCardSlotPhoto} />
              ))
            : showVisualCardsX.map((card, i) => <VisualCard key={i} card={card} note="expert" />)}
        </div>
        {editing && <CardPicker onAdd={addDraftVisualCard} />}
      </BIPBlock>

      <BIPBlock num="7" title="기록과 재검토">
        <div style={{ fontSize: 12, color: MUTE, marginBottom: 8 }}>인쇄한 뒤 담당 선생님이 채우는 칸입니다.</div>
        <BulletList items={REVIEW_ROWS.map(([k, ex]) => k === "목표" ? `${k}: ${ex}` : `${k}: ________ ${ex}`.trim())} />
      </BIPBlock>

      {/* AI 맞춤 생성 */}
      <div style={{ marginTop: 18, borderTop: `1px dashed ${PKL}`, paddingTop: 16, display: (readOnly || (!BIP_WRITE_AI_ON && !usingAi && !aiStale)) ? "none" : undefined }}>
        {!BIP_WRITE_AI_ON && aiStale && (
          <div style={{ padding: "8px 12px", background: "#FFF6E9", border: "1px solid #F0D9A8", borderRadius: 8, fontSize: 12, color: "#8A6D3B", lineHeight: 1.6 }}>
            예전 AI 글은 지금 2차 기능과 맞지 않아 쓰지 않고, 기본 문안을 보여 드립니다. (AI 글쓰기가 꺼져 있어 다시 만들 수는 없습니다. 2차 기능을 예전대로 돌리면 다시 보입니다.)
          </div>
        )}
        {BIP_WRITE_AI_ON && aiStale && aiState !== "loading" && (
          <div data-testid="ai-stale" style={{ marginBottom: 8, padding: "8px 12px", background: "#FFF6E9", border: "1px solid #F0D9A8", borderRadius: 8, fontSize: 12, color: "#8A6D3B", lineHeight: 1.6 }}>
            예전 AI 글은 지금 2차 기능과 맞지 않아 쓰지 않고 있습니다. 다시 만들어 주세요.
          </div>
        )}
        {BIP_WRITE_AI_ON && !usingAi && (
          <>
            <button onClick={runAI} disabled={aiState === "loading" || editing} title={editing ? "편집을 저장하거나 취소한 뒤 사용할 수 있습니다" : ""} style={{ ...btnPrimary, width: "100%", opacity: (aiState === "loading" || editing) ? 0.6 : 1 }}>
              {aiState === "loading" ? "✨ AI가 이 아동에 맞게 작성 중..." : "✨ AI로 이 아동 맞춤 BIP 생성하기"}
            </button>
            <div style={{ fontSize: 11, color: MUTE, textAlign: "center", marginTop: 8, lineHeight: 1.5 }}>
              위 기본 중재안은 크레딧 없이 즉시 생성돼요. AI 맞춤 생성은 눌렀을 때만, 케이스의 ABC 기록·평가 정보를 반영해 중재안을 새로 작성합니다.
            </div>
          </>
        )}

        {aiState === "loading" && <AiProgress />}
        {aiState === "error" && (
          <div style={{ marginTop: 10, padding: "10px 14px", background: "#FFF0F0", border: "1px solid #F0B0B0", borderRadius: 10, fontSize: 12.5, color: "#C04040" }}>
            {aiErr}
          </div>
        )}

        {usingAi && (
          <div style={{ padding: "12px 14px", background: "#F5F0FA", border: "1px solid #D9C9F0", borderRadius: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 15 }}>✨</span>
              <span style={{ fontWeight: 700, fontSize: 14, color: "#6B5B8A" }}>AI 맞춤 중재안이 만들어져 있어요</span>
              {BIP_WRITE_AI_ON && <button onClick={runAI} disabled={aiState === "loading" || editing} style={{ marginLeft: "auto", fontSize: 11, color: "#8A6FB0", background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>
                {aiState === "loading" ? "생성 중..." : "↻ 다시 생성"}
              </button>}
              <button onClick={clearAI} style={{ marginLeft: BIP_WRITE_AI_ON ? undefined : "auto", fontSize: 11, color: MUTE, background: "none", border: "none", cursor: "pointer" }}>기본으로</button>
            </div>
            <div style={{ fontSize: 11, color: "#8A6FB0", marginTop: 8, lineHeight: 1.6 }}>
              {expTextEdited
                ? <>지금 화면·PDF·복사에는 <b>직접 고친 글</b>이 쓰이고 있습니다. AI 글을 쓰려면 위쪽 노란 줄의 <b>"✨ AI 글로 바꾸기"</b>를 누르세요.</>
                : <>2~4번 중재안에 이 아동 정보(ABC 기록·평가)를 반영한 AI 글이 쓰이고 있습니다. <b>전문가 검토 후 사용</b>하시는 편이 좋습니다. PDF·복사에도 이 내용이 반영됩니다.</>}
            </div>
            {!expTextEdited && aiBip._safetyDropped > 0 && (
              <div style={{ fontSize: 11, color: "#A0602E", marginTop: 6, lineHeight: 1.6 }}>
                ⚠ AI가 쓴 문장 중 몸으로 제지하거나 위기 절차를 정한 {aiBip._safetyDropped}개는 뺐습니다. 위기·안전은 5번 고정 칸을 따릅니다.
              </div>
            )}
            {!expTextEdited && aiBip._filled && aiBip._filled.length > 0 && (
              <div style={{ fontSize: 11, color: "#A0602E", marginTop: 6, lineHeight: 1.6 }}>
                ⚠ AI 응답이 끊기거나 쓸 수 없는 내용이라 <b>{aiBip._filled.map((k) => ({ antecedent: "2. 선행중재", replacement: "3. 대체행동중재", consequence: "4. 후속결과중재" }[k])).join(", ")}</b> 부분은 기본 문안으로 채웠습니다.{BIP_WRITE_AI_ON ? ' "↻ 다시 생성"을 누르면 새로 만듭니다.' : ""}
              </div>
            )}
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}

// AI에 보낼 아이 정보: 편집본 사진·AI 결과 같은 큰 칸은 빼고 보낸다 (느려지거나 실패하지 않게)
function childForAI(c) {
  const out = {};
  Object.keys(c || {}).forEach((k) => {
    if (/^(editedBip_|editedParent_|aiBip_|aiParent_)/.test(k)) return;
    if (k === "_mt" || k === "_ownerId" || k === "bipFunc") return;
    out[k] = c[k];
  });
  const liveAge = ageOf(c); // 등록할 때 나이가 아니라 지금 나이로 보낸다
  if (liveAge) out.age = liveAge;
  return out;
}

// AI 서버는 로그인한 사람만 쓸 수 있다: 로그인 토큰을 붙여 보낸다
async function aiAuthHeaders() {
  const token = await getValidAccessToken();
  if (!token) throw new Error("로그인이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.");
  return { "Content-Type": "application/json", "Authorization": `Bearer ${token}` };
}

// AI 서버 부르기: 90초 넘게 답이 없으면 멈추고, 오류는 한국어로 알린다
async function callBipAI(payload) {
  const SUPABASE_FN_URL = "https://vdubgrxwijydwfabwpnk.supabase.co/functions/v1/bip-ai";
  let res;
  try {
    const headers = await aiAuthHeaders();
    res = await fetchWithTimeout(SUPABASE_FN_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    }, 90000);
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("AI 응답이 90초 넘게 오지 않아 멈췄습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.");
    if (e && /로그인/.test(e.message || "")) throw e;
    throw new Error("인터넷 연결이 끊겨 AI에 연결하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.");
  }
  if (!res.ok) {

    if (res.status === 401) throw new Error("로그인이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.");
    let msg = "AI 서버에서 오류가 났습니다. 잠시 뒤 다시 시도해 주세요.";
    try { const e = await res.json(); if (e.error) msg = "AI 서버 오류: " + e.error; } catch (_) {}
    throw new Error(msg);
  }
  return res;
}

// 원장 목록 중 안전 단서가 든 항목은 AI가 빼거나 바꿨으면 원문으로 다시 넣는다
const SAFETY_MARKERS = ["※", "적용 여부를 먼저 정한", "적용 여부·신체 개입 범위를 먼저 정한", "소거 절차를 적용하지", "병원 진료", "안전 범위", "위험하지 않은", "다치게 하는", "먼저 정한 뒤", "바로 따라가 안전하게", "안전한 곳에 있는지 확인", "담담하게 돌려주게"];
// 기본 문안의 ※ 문장(맨 앞이면 맨 앞, 아니면 맨 뒤)이 글에 없으면 다시 넣는다. 같은 ※ 문장은 앞 14글자로 알아본다
function keepStarItems(items, baseItems) {
  if (!Array.isArray(items)) return items;
  const key = (t) => String(t).replace(/^\s*※/, "").replace(/\s/g, "").slice(0, 14);
  const out = [...items];
  (baseItems || []).forEach((b, i) => {
    if (!/^\s*※/.test(b)) return;
    if (out.some((t) => /^\s*※/.test(t) && key(t) === key(b))) return;
    if (i === 0) out.unshift(b); else out.push(b);
  });
  return out;
}
function keepSafetyItems(aiItems, baseItems) {
  const out = [...(aiItems || [])];
  let restored = 0;
  (baseItems || []).forEach((b) => {
    const marks = SAFETY_MARKERS.filter((m) => b.includes(m));
    if (!marks.length) return;
    if (out.some((t) => marks.every((m) => t.includes(m)))) return;
    out.push(b); restored += 1;
  });
  return { items: out, restored };
}

// AI가 [2차·○○] 항목을 다 빼 버리면 1번 칸의 2차 기능과 중재가 어긋나므로, 기본 문장에서 다시 붙인다
// (선행·대체는 그 기능의 첫 항목 하나, 후속은 그 기능 항목 전부)
// AI 결과 정리: '[2차·○○]' 같은 자리표시를 지우고, 여러 항목에 되풀이된 같은 문장과 거의 같은 항목을 하나만 남긴다
function tidyItems(items) {
  const norm = (t) => String(t).replace(/^\s*(※|\[2차·[^\]]+\])\s*/, "").replace(/[\s"'“”‘’.,·]/g, "");
  const seenSent = new Set(), out = [];
  (items || []).forEach((raw) => {
    let t = String(raw).replace(/^\[2차·○○\]\s*/, "").trim();
    // 같은 문장(15자 이상)이 앞 항목에 이미 있으면 이 항목에서는 뺀다
    const sents = t.split(/(?<=[.다요])\s+/);
    const kept = sents.filter((x) => { const k = norm(x); if (k.length < 15) return true; if (seenSent.has(k)) return false; seenSent.add(k); return true; });
    t = kept.join(" ").trim();
    if (!t) return;
    // 앞 25자가 같은 항목이 이미 있으면(같은 문장을 조금 바꿔 쓴 것) ※·안전 표시가 많은 쪽을 남긴다
    const key = norm(t).slice(0, 25);
    const i = out.findIndex((o) => key.length >= 20 && norm(o).slice(0, 25) === key);
    if (i === -1) { out.push(t); return; }
    const score = (x) => SAFETY_MARKERS.filter((m) => x.includes(m)).length;
    if (score(t) > score(out[i])) out[i] = t;
  });
  return out;
}
// AI가 기본 문장의 숫자(예: 20~30분마다 2~3분씩)를 '(  )분마다'처럼 빈칸으로 바꿔 버리면 기본 문장의 숫자를 되살린다
function restoreTemplateNumbers(aiItems, baseItems) {
  const UNIT = "(분마다|분씩|분 동안|분|초|회|번|개)";
  const pool = {};
  (baseItems || []).join(" ").replace(new RegExp("(\\d+(?:~\\d+)?)\\s*" + UNIT, "g"), (m, n, u) => { (pool[u] = pool[u] || []).push(n); return m; });
  return (aiItems || []).map((t) => {
    const used = {};
    return String(t).replace(new RegExp("\\(\\s*_*\\s*\\)\\s*" + UNIT, "g"), (m, u) => {
      const list = pool[u] || []; const i = used[u] || 0;
      if (i >= list.length) return m; // 기본 문장에 그 숫자가 없으면 빈칸 그대로(선생님이 채움)
      used[u] = i + 1; return list[i] + u;
    });
  });
}
function keepSecondaryItems(aiItems, baseItems, key) {
  const out = [...(aiItems || [])];
  const tagOf = (t) => (String(t).match(/^\[2차·[^\]]+\]/) || [])[0];
  const tags = [...new Set((baseItems || []).map(tagOf).filter(Boolean))];
  tags.forEach((tag) => {
    if (out.some((t) => String(t).startsWith(tag))) return;
    const items = (baseItems || []).filter((b) => b.startsWith(tag));
    (key === "consequence" ? items : items.slice(0, 1)).forEach((b) => out.push(b));
  });
  return out;
}
// 1차 기능의 핵심 후속결과(회피 소거·무관심·선호물 미제공)가 AI 결과에 없으면 기본 문장을 다시 넣는다
const CORE_CON = {
  escape: { re: /(회피|벗어나)[^.]*못하게|과제[를을]?\s*(지속|이어|유지|완료|거두지)|과제\s*요구[를을]?\s*거두지/, pick: (L) => L.consequence.find((t) => /회피하지는 못하게|벗어나지 못하게/.test(t)) },
  attention: { re: /무관심|반응[을]?\s*최소|소거/, pick: (L) => L.consequence.find((t) => /무관심/.test(t)) },
  tangible: { re: /(얻지|주지|제공하지)\s*(못하게|않)|얻지 못/, pick: (L) => L.consequence.find((t) => /얻지 못하게/.test(t)) },
};
function keepCoreConsequence(items, bip) {
  const core = CORE_CON[bip.func];
  if (!core) return items;
  const own = items.filter((t) => !/^\[2차·/.test(t) && !/^※/.test(t));
  if (own.some((t) => core.re.test(t))) return items;
  const base = (bip.consequence || []).filter((t) => !/^\[2차·/.test(t) && !/^※/.test(t));
  const pick = base.find((t) => core.re.test(t));
  if (!pick) return items;
  const lead = items.findIndex((t) => !/^※/.test(t)); // ※ 문장들 바로 뒤에 넣는다
  const at = lead === -1 ? items.length : lead;
  return [...items.slice(0, at), pick, ...items.slice(at)];
}

// AI 결과에서 몸으로 제지·격리하는 내용이나 AI가 스스로 만든 위기 절차는 뺀다.
// (위기·안전은 고정 칸 '위기 대처 및 안전'에만 들어간다)
const AI_UNSAFE_RE = /제지|제압|붙잡아\s*(막|멈|제|두)|붙들어|신체\s*(적\s*)?(개입|억제|구속)(?!\s*(없이|범위|여부))|몸으로\s*막|(팔|손|몸)을\s*잡아\s*(막|멈|당기|끌)|격리|쿨\s*다운|타임\s*아웃\s*(방|룸|공간)|\d+\s*m\s*이상\s*(떨어|거리)|(^|[^분])위기\s*(상황|시|때|절차)/;
function dropUnsafeAI(items) {
  const keep = [], dropped = [];
  (items || []).forEach((t) => (AI_UNSAFE_RE.test(t) ? dropped : keep).push(t));
  return { keep, dropped: dropped.length };
}

// ── Claude API 호출: 이 아동 맞춤 BIP 전체 재작성 ───
// AI가 다듬은 기능 가설은 기능을 바꾸지 않았을 때만 쓴다 (기능 핵심 말이 있어야 하고, 위험 문장·빈 내용이면 버림)
const HYP_KEY = { attention: /관심/, escape: /벗어나|회피|피하/, tangible: /얻|갖|원하는/, sensory: /감각|자동강화/, physical: /통증|불편|아픔|아파/ };
function hypothesisOk(t, func) {
  if (!t || t.length < 20 || t.length > 500) return false;
  if (AI_UNSAFE_RE.test(t)) return false;
  return !!(HYP_KEY[func] && HYP_KEY[func].test(t));
}
async function enhanceBIPWithAI(bip, c, onDelta) {
  const isPbs = c.type === "pbs";

  // [3단계] 프롬프트 조립을 서버(bip-ai)로 이관. 여기선 재료(child·bip·isPbs)만 보낸다.
  // sonnet-5: 지침 준수·글 품질이 중요한 BIP 생성용(haiku보다 개별화·정확도 높음). stream:false로 JSON 한번에.
  const res = await callBipAI({ type: "bip", child: childForAI(c), bip, isPbs, model: "claude-sonnet-5", max_tokens: 4000, stream: false });

  // SSE(text/event-stream) 스트림을 읽어 텍스트 델타를 이어붙인다.
  // (스트림이 아니라 그냥 JSON이 오는 경우 — 하위호환 — 도 처리)
  const ctype = res.headers.get("content-type") || "";
  let text = "";
  if (ctype.includes("text/event-stream") && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let streamErr = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const evt = JSON.parse(jsonStr);
          if (evt.type === "delta" && evt.text) {
            text += evt.text;
            if (typeof onDelta === "function") { try { onDelta(text); } catch (_) {} }
          } else if (evt.type === "error") {
            streamErr = evt.error || "AI 스트림 오류";
          }
        } catch (_) { /* 파싱 실패 라인 무시 */ }
      }
    }
    if (streamErr && !text) throw new Error(streamErr);
  } else {
    const data = await res.json();
    text = Array.isArray(data.content)
      ? data.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")
      : (data.text || "");
  }

  // JSON 파싱 → 실패 시 잘린 응답도 최대한 복구
  const cleaned = String(text).replace(/```json|```/g, "").trim();
  const arr = (v) => Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];

  let result = null;
  // 1차: 정상 JSON 파싱 시도
  try {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end !== -1 && end > start) {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      result = { antecedent: arr(parsed.antecedent), replacement: arr(parsed.replacement), consequence: arr(parsed.consequence) };
      if (typeof parsed.hypothesis === "string" && hypothesisOk(parsed.hypothesis.trim(), bip.func)) result.hypothesis = parsed.hypothesis.trim();
    }
  } catch (_) { result = null; }

  // 2차: 정상 파싱 실패(응답 잘림 등) → 각 배열을 정규식으로 부분 추출
  if (!result || (!result.antecedent.length && !result.replacement.length && !result.consequence.length)) {
    const pick = (key) => {
      const m = cleaned.match(new RegExp('"' + key + '"\\s*:\\s*\\[([\\s\\S]*?)(\\]|$)'));
      if (!m) return [];
      // "문자열" 항목들만 추출 (마지막 미완성 토막은 제외)
      const items = m[1].match(/"((?:[^"\\]|\\.)*)"/g) || [];
      return items.map((s) => { try { return JSON.parse(s); } catch { return s.replace(/^"|"$/g, ""); } }).map((x) => String(x).trim()).filter(Boolean);
    };
    result = { antecedent: pick("antecedent"), replacement: pick("replacement"), consequence: pick("consequence") };
  }

  if (!result.antecedent.length && !result.replacement.length && !result.consequence.length) {
    throw new Error("AI가 내용을 만들지 못했습니다. 다시 시도해 주세요.");
  }
  // 제지·위기 절차 문장은 빼고 몇 개 뺐는지 기록
  let safetyDropped = 0;
  ["antecedent", "replacement", "consequence"].forEach((k) => {
    const r = dropUnsafeAI(result[k]); result[k] = r.keep; safetyDropped += r.dropped;
  });
  // 응답이 중간에 잘리거나 위 이유로 빈 섹션이 생기면 기본 문안으로 채우고 표시해 둔다
  const filled = [];
  ["antecedent", "replacement", "consequence"].forEach((k) => {
    if (!result[k].length) return;
    result[k] = keepSafetyItems(result[k], bip[k]).items;
    result[k] = restoreTemplateNumbers(result[k], bip[k]);
    result[k] = keepSecondaryItems(result[k], bip[k], k);
    result[k] = tidyItems(result[k]);
  });
  // 1차 기능의 핵심 후속결과(소거)가 빠지면 기본 문장을 다시 넣는다
  if (result.consequence.length) result.consequence = keepCoreConsequence(result.consequence, bip);
  if (result.consequence.length) result.consequence = tidyItems(result.consequence); // 다시 넣은 문장과 겹치는 단서 정리
  ["antecedent", "replacement", "consequence"].forEach((k) => {
    if (!result[k].length) { result[k] = [...(bip[k] || [])]; filled.push(k); }
  });
  if (filled.length) result._filled = filled;
  if (safetyDropped) result._safetyDropped = safetyDropped;
  return result;
}

// ── 부모님용 쉬운 안내를 AI가 이 아이 맞춤으로 재작성 ───
async function enhanceParentBIP(bip, c, parentBase) {
  // [3단계] 프롬프트 조립을 서버(bip-ai)로 이관. 재료(child·bip)만 보낸다.
  const res = await callBipAI({ type: "parent", child: childForAI(c), bip, parentBase: parentBase || parentBipFor(bip.func, bip.setting, bip.secondaryFuncs, bip.flags), model: "claude-sonnet-5", max_tokens: 4000, stream: false });
  const data = await res.json();
  const text = Array.isArray(data.content)
    ? data.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")
    : (data.text || "");
  const cleaned = String(text).replace(/```json|```/g, "").trim();
  const arr = (v) => Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [];

  let out = null;
  try {
    const s = cleaned.indexOf("{"), e = cleaned.lastIndexOf("}");
    if (s !== -1 && e !== -1 && e > s) {
      const p = JSON.parse(cleaned.slice(s, e + 1));
      out = { why: String(p.why || "").trim(), prevent: arr(p.prevent), teach: arr(p.teach), respond: arr(p.respond) };
    }
  } catch (_) { out = null; }

  // 잘린 응답 복구
  if (!out || (!out.why && !out.prevent.length && !out.teach.length && !out.respond.length)) {
    const pickStr = (k) => { const m = cleaned.match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"')); return m ? m[1].replace(/\\"/g, '"') : ""; };
    const pickArr = (k) => {
      const m = cleaned.match(new RegExp('"' + k + '"\\s*:\\s*\\[([\\s\\S]*?)(\\]|$)'));
      if (!m) return [];
      return (m[1].match(/"((?:[^"\\]|\\.)*)"/g) || []).map((s) => { try { return JSON.parse(s); } catch { return s.replace(/^"|"$/g, ""); } }).map((x) => String(x).trim()).filter(Boolean);
    };
    out = { why: pickStr("why"), prevent: pickArr("prevent"), teach: pickArr("teach"), respond: pickArr("respond") };
  }

  if (!out.why && !out.prevent.length && !out.teach.length && !out.respond.length) {
    throw new Error("AI가 내용을 만들지 못했습니다. 다시 시도해 주세요.");
  }
  let safetyDropped = 0;
  if (out.why && AI_UNSAFE_RE.test(out.why)) { out.why = ""; safetyDropped += 1; }
  ["prevent", "teach", "respond"].forEach((k) => {
    const r = dropUnsafeAI(out[k]); out[k] = r.keep; safetyDropped += r.dropped;
  });
  // 빈 항목은 기존 템플릿으로 보완하고 표시해 둔다
  const defBase = parentBipFor(bip.func, bip.setting, bip.secondaryFuncs, bip.flags);
  const base = parentBase || defBase; // 빈 칸은 AI에 준 바탕(선생님 편집본 또는 기본 문안)으로 채움
  const filled = [];
  if (!out.why) filled.push("why");
  ["prevent", "teach", "respond"].forEach((k) => { if (!out[k].length) filled.push(k); });
  const r = {
    why: out.why || base.why,
    prevent: out.prevent.length ? tidyItems(restoreTemplateNumbers(keepSafetyItems(out.prevent, defBase.prevent).items, defBase.prevent)) : base.prevent,
    teach: out.teach.length ? tidyItems(restoreTemplateNumbers(keepSafetyItems(out.teach, defBase.teach).items, defBase.teach)) : base.teach,
    respond: out.respond.length ? tidyItems(restoreTemplateNumbers(keepSafetyItems(out.respond, defBase.respond).items, defBase.respond)) : base.respond,
  };
  if (filled.length) r._filled = filled;
  if (safetyDropped) r._safetyDropped = safetyDropped;
  return r;
}

// ── 종이 설문 사진 인식 (Claude 비전) ───────────
// 이미지 + 문항목록 → 각 문항 응답값 배열(JSON)
async function readAssessmentPhoto(scaleId, file) {
  const scale = SCALES[scaleId];
  const opts = SCALE_OPTIONS[scale.scale];
  const validSet = new Set(opts.map((o) => o.v));
  const n = scale.items.length;

  const mediaType = file.type || "image/jpeg";
  const isPdf = mediaType === "application/pdf" || /\.pdf$/i.test(file.name || "");

  // PDF는 {stacked, pages} 반환. 사진은 단일 이미지.
  let stackedJpeg, pageJpegs;
  if (isPdf) {
    const r = await pdfToStackedJpeg(file);
    stackedJpeg = r.stacked;
    pageJpegs = r.pages; // 페이지별 이미지 배열
  } else {
    stackedJpeg = await imageToOcrJpeg(file);
    pageJpegs = null;
  }

  const SUPABASE_FN_URL = "https://vdubgrxwijydwfabwpnk.supabase.co/functions/v1/bip-ai";

  // 이미지 한 장 판독 → [{n,v},...] 반환. itemRange를 주면 그 범위만.
  const readChunk = async (jpegB64, itemRange) => {
    const res = await fetch(SUPABASE_FN_URL, {
      method: "POST",
      headers: await aiAuthHeaders(),
      body: JSON.stringify({ type: "ocr-scale", scaleId, itemRange, image: { media_type: "image/jpeg", data: jpegB64 }, model: "claude-sonnet-5", max_tokens: 1500, stream: false }),
    });
    if (!res.ok) {

      if (res.status === 401) throw new Error("로그인이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.");
      let msg = "사진 인식 서버 오류";
      try { const e = await res.json(); if (e.error) msg = e.error; } catch (_) {}
      throw new Error(msg);
    }
    const data = await res.json();
    const raw = Array.isArray(data.content)
      ? data.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")
      : (data.text || "");
    const cleaned = String(raw).replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("["), end = cleaned.lastIndexOf("]");
    return JSON.parse(cleaned.slice(start, end + 1));
  };

  const answers = scale.items.map(() => null);
  const applyRows = (rows) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((row) => {
      const idx = (Number(row.n) || 0) - 1;
      const v = row.v;
      if (idx >= 0 && idx < answers.length && v != null && validSet.has(String(v))) {
        answers[idx] = String(v);
      }
    });
  };

  // MAS(0~6점, 7칸)는 한 장으로 보내면 문항-점수 줄이 밀려 오독된다.
  // PDF면 페이지 단위로 나눠 판독(각 페이지의 문항만) → 밀림 최소화. AI는 문항 번호를 이미지에서 직접 읽어 반환.
  const useSplit = scale.scale === "s0to6" && n >= 12 && isPdf && pageJpegs && pageJpegs.length >= 2;
  try {
    if (useSplit) {
      const results = await Promise.all(
        pageJpegs.map((img) => readChunk(img, null)) // 각 페이지에 보이는 문항을 번호 그대로
      );
      results.forEach((rows) => applyRows(rows));
    } else {
      applyRows(await readChunk(stackedJpeg, null));
    }
  } catch (e) {
    if (e && /로그인/.test(e.message || "")) throw e;
    throw new Error("사진에서 응답을 해석하지 못했어요. 더 선명한 사진으로 다시 시도하거나 직접 입력해 주세요.");
  }
  return answers;
}

// ── FAST 앞부분(서술형 정보) 사진/PDF 인식 → preInfo 객체 자동 채움 ──
// 사진/캡처 이미지 → OCR 판독용으로 해상도 정규화한 JPEG base64(순수 데이터)로 반환.
// 화면 캡처나 작게 찍은 사진은 글자·동그라미가 작아 AI가 헷갈리므로, 가로를 넉넉히 키운다.
// (PDF 렌더처럼 선명하게 만들어 판독 정확도를 높이는 목적. 대비/샤프닝은 건드리지 않아 필기 손상 없음.)
// base64 JPEG(순수 데이터)를 세로로 n등분해 각 조각의 base64 배열로 반환.
// 조각 경계에서 문항이 잘리지 않도록 위아래로 overlapRatio만큼 겹쳐서 자른다.
async function splitJpegVertically(base64, n = 2, overlapRatio = 0.06) {
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("이미지를 나누지 못했어요."));
    im.src = "data:image/jpeg;base64," + base64;
  });
  const W = img.width, H = img.height;
  const seg = H / n;
  const overlap = seg * overlapRatio;
  const out = [];
  for (let i = 0; i < n; i++) {
    const top = Math.max(0, Math.floor(i * seg - (i > 0 ? overlap : 0)));
    const bottom = Math.min(H, Math.ceil((i + 1) * seg + (i < n - 1 ? overlap : 0)));
    const h = bottom - top;
    const canvas = document.createElement("canvas");
    canvas.width = W; canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, h);
    ctx.drawImage(img, 0, top, W, h, 0, 0, W, h);
    out.push(canvas.toDataURL("image/jpeg", 0.92).split(",")[1]);
  }
  return out;
}

async function imageToOcrJpeg(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("파일을 불러오지 못했어요."));
    r.readAsDataURL(file);
  });
  const img = await new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("이미지를 불러오지 못했어요."));
    im.src = dataUrl;
  });
  // 가로 목표 2200px. 원본이 이미 크면 그대로(최대 2200), 작으면 키운다.
  const TARGET_W = 2200, MAX_H = 8000;
  let scale = TARGET_W / img.width;
  // 세로가 너무 길어지면(문항표 등) 높이 상한에 맞춰 축소
  if (img.height * scale > MAX_H) scale = MAX_H / img.height;
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const out = canvas.toDataURL("image/jpeg", 0.92);
  return out.split(",")[1];
}

// PDF → 첫 페이지 JPEG 변환용 (pdf.js를 CDN에서 1회 로드)
let _pdfjsPromise = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (_pdfjsPromise) return _pdfjsPromise;
  _pdfjsPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
    s.onload = () => {
      try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; } catch (e) {}
      resolve(window.pdfjsLib);
    };
    s.onerror = () => reject(new Error("PDF 처리 모듈을 불러오지 못했습니다."));
    document.head.appendChild(s);
  });
  return _pdfjsPromise;
}
// PDF 파일 → 모든 페이지를 세로로 이어붙인 한 장의 JPEG base64(순수 데이터)로 반환
async function pdfToStackedJpeg(file) {
  const pdfjsLib = await loadPdfJs();
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  const n = pdf.numPages;

  // 1) 각 페이지를 개별 캔버스로 렌더
  const pages = [];
  let maxW = 0;
  for (let i = 1; i <= n; i++) {
    const page = await pdf.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(5, Math.max(2.2, 2600 / baseVp.width));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    const cx = c.getContext("2d");
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: cx, viewport: vp }).promise;
    pages.push(c);
    if (c.width > maxW) maxW = c.width;
  }

  // 2) 세로로 합치기 (Anthropic 이미지 제한: 어느 변도 8000px 초과 불가 → 7800px로 제한)
  const GAP = 12, MAX_H = 7800;
  let totalH = pages.reduce((s, c) => s + c.height, 0) + GAP * (pages.length - 1);
  let ratio = 1;
  if (totalH > MAX_H) ratio = MAX_H / totalH;

  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.floor(maxW * ratio));
  out.height = Math.max(1, Math.floor(totalH * ratio));
  const octx = out.getContext("2d");
  octx.fillStyle = "#fff"; octx.fillRect(0, 0, out.width, out.height);
  let y = 0;
  for (const c of pages) {
    const w = c.width * ratio, h = c.height * ratio;
    octx.drawImage(c, 0, y, w, h);
    y += h + GAP * ratio;
  }
  const dataUrl = out.toDataURL("image/jpeg", 0.85);
  // 페이지별 개별 JPEG도 만들어 함께 반환 (척도 판독 시 페이지 단위로 나눠 읽기 위함)
  const perPage = pages.map((c) => {
    // 각 페이지를 개별 캔버스로 (이미 렌더된 c를 그대로 JPEG로)
    return c.toDataURL("image/jpeg", 0.9).split(",")[1];
  });
  return { stacked: dataUrl.split(",")[1], pages: perPage };
}

// (하위호환) 합친 이미지 base64만 필요할 때
async function pdfToStackedJpegFlat(file) {
  const r = await pdfToStackedJpeg(file);
  return r.stacked;
}

async function readFastPrePhoto(file) {
  const mediaType = file.type || "image/jpeg";
  const isPdf = mediaType === "application/pdf" || /\.pdf$/i.test(file.name || "");
  // PDF는 native 문서 블록 대신 이미지로 변환해 보낸다(요청 크기·처리속도 안정).
  let payload;
  if (isPdf) {
    const jpegB64 = await pdfToStackedJpegFlat(file);
    payload = { image: { media_type: "image/jpeg", data: jpegB64 } };
  } else {
    // 사진/캡처는 OCR용으로 해상도를 키워 선명하게 보낸다(판독 정확도 향상).
    const jpegB64 = await imageToOcrJpeg(file);
    payload = { image: { media_type: "image/jpeg", data: jpegB64 } };
  }

  const SUPABASE_FN_URL = "https://vdubgrxwijydwfabwpnk.supabase.co/functions/v1/bip-ai";
  const res = await fetch(SUPABASE_FN_URL, {
    method: "POST",
    headers: await aiAuthHeaders(),
    body: JSON.stringify({ type: "ocr-fastpre", ...payload, model: "claude-sonnet-5", max_tokens: 1500, stream: false }),
  });
  if (!res.ok) {

    if (res.status === 401) throw new Error("로그인이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.");
    let msg = "파일 인식 서버 오류";
    try { const e = await res.json(); if (e.error) msg = e.error; } catch (_) {}
    throw new Error(msg);
  }
  const data = await res.json();
  let text = "";
  if (Array.isArray(data.content)) text = data.content.map((b) => b.text || "").join("");
  else if (typeof data.content === "string") text = data.content;
  text = text.trim().replace(/^```json/i, "").replace(/^```/, "").replace(/```$/, "").trim();
  let obj;
  try { obj = JSON.parse(text); } catch (_) { throw new Error("사진에서 정보를 읽지 못했어요. 직접 입력해 주세요."); }
  return obj && typeof obj === "object" ? obj : {};
}

// ── ABC 관찰기록 사진 인식 → {when, antecedent, behavior, consequence} ──
async function readAbcPhoto(file) {
  const base64 = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(new Error("사진을 불러오지 못했어요."));
    r.readAsDataURL(file);
  });
  const mediaType = file.type || "image/jpeg";

  // [3단계] ABC 판독 프롬프트 조립을 서버(bip-ai)로 이관. 이미지만 보낸다.
  const SUPABASE_FN_URL = "https://vdubgrxwijydwfabwpnk.supabase.co/functions/v1/bip-ai";
  const res = await fetch(SUPABASE_FN_URL, {
    method: "POST",
    headers: await aiAuthHeaders(),
    body: JSON.stringify({ type: "ocr-abc", ...((file.type === "application/pdf" || /\.pdf$/i.test(file.name || "")) ? { file: { media_type: "application/pdf", data: base64 } } : { image: { media_type: mediaType, data: base64 } }), model: "claude-sonnet-5", max_tokens: 1200, stream: false }),
  });
  if (!res.ok) {

    if (res.status === 401) throw new Error("로그인이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.");
    let msg = "사진 인식 서버 오류";
    try { const e = await res.json(); if (e.error) msg = e.error; } catch (_) {}
    throw new Error(msg);
  }
  const data = await res.json();
  const raw = Array.isArray(data.content)
    ? data.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")
    : (data.text || "");

  const cleaned = String(raw).replace(/```json|```/g, "").trim();
  let parsed;
  try {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    parsed = JSON.parse(cleaned.slice(start, end + 1));
  } catch (e) {
    throw new Error("사진에서 내용을 해석하지 못했어요. 더 선명한 사진으로 다시 시도하거나 직접 입력해 주세요.");
  }
  return {
    when: String(parsed.when || "").trim(),
    antecedent: String(parsed.antecedent || "").trim(),
    behavior: String(parsed.behavior || "").trim(),
    consequence: String(parsed.consequence || "").trim(),
  };
}

// ── PDF 내보내기용 시각카드 아이콘 SVG 문자열 (화면 CardIcon과 동일) ──
function cardIconSvg(name) {
  // 이모지로 표현 (표정·사람·사물)
  const emojiMap = {
    help: "🙋", rest: "😌", look: "👀", together: "🤝", me: "🙋",
    wait: "⏳", give: "🤲", want: "❤️", corner: "🏠", happy: "😊", sad: "😢",
  };
  if (emojiMap[name]) {
    return `<span style="font-size:30px;line-height:1;">${emojiMap[name]}</span>`;
  }
  // SVG 유지 (yes/stop/fidget)
  const P = {
    yes: '<circle cx="24" cy="24" r="16" fill="#DCF0E1" stroke="#5C9A72" stroke-width="2.4"/><path d="M16 24l5 5 11-11" fill="none" stroke="#5C9A72" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
    stop: '<path d="M17 5h14l12 12v14L31 43H17L5 31V17z" fill="#E84D7F"/><ellipse cx="18" cy="13" rx="5" ry="2.6" fill="#fff" opacity="0.28"/><path d="M18 18l12 12M30 18L18 30" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>',
    fidget: '<circle cx="24" cy="24" r="13" fill="#D9C9F0" stroke="#8A6FB0" stroke-width="2"/><g fill="#B79AE0"><circle cx="24" cy="9" r="3.5"/><circle cx="24" cy="39" r="3.5"/><circle cx="9" cy="24" r="3.5"/><circle cx="39" cy="24" r="3.5"/><circle cx="13" cy="13" r="3"/><circle cx="35" cy="13" r="3"/><circle cx="13" cy="35" r="3"/><circle cx="35" cy="35" r="3"/></g><circle cx="24" cy="24" r="5" fill="#fff" opacity="0.6"/>',
  };
  const body = P[name] || P.yes;
  return `<svg width="30" height="30" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
}

// 시각카드 1장 → 워드용 HTML 문자열
// ── 시각카드 그림: 기기마다 다르게 보이는 이모지 대신 고화질 입체 그림(Microsoft Fluent Emoji 3D, MIT 허가)으로 ──
const FLUENT_BASE = "https://cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@main/assets/";
const FLUENT_MAP = {
"1️⃣": "Keycap%201/3D/keycap_1_3d.png",
"2️⃣": "Keycap%202/3D/keycap_2_3d.png",
"⏰": "Alarm%20clock/3D/alarm_clock_3d.png",
"⏳": "Hourglass%20not%20done/3D/hourglass_not_done_3d.png",
"☀️": "Sun/3D/sun_3d.png",
"☁️": "Cloud/3D/cloud_3d.png",
"✂": "Scissors/3D/scissors_3d.png",
"✋": "Raised%20hand/Default/3D/raised_hand_3d_default.png",
"✌️": "Victory%20hand/Default/3D/victory_hand_3d_default.png",
"✏️": "Pencil/3D/pencil_3d.png",
"✨": "Sparkles/3D/sparkles_3d.png",
"❌": "Cross%20mark/3D/cross_mark_3d.png",
"❤️": "Red%20heart/3D/red_heart_3d.png",
"➕": "Plus/3D/plus_3d.png",
"➡️": "Right%20arrow/3D/right_arrow_3d.png",
"⭐": "Star/3D/star_3d.png",
"⭕": "Hollow%20red%20circle/3D/hollow_red_circle_3d.png",
"🌅": "Sunrise/3D/sunrise_3d.png",
"🌙": "Crescent%20moon/3D/crescent_moon_3d.png",
"🌟": "Glowing%20star/3D/glowing_star_3d.png",
"🌧️": "Cloud%20with%20rain/3D/cloud_with_rain_3d.png",
"🌬️": "Wind%20face/3D/wind_face_3d.png",
"🍚": "Cooked%20rice/3D/cooked_rice_3d.png",
"🍪": "Cookie/3D/cookie_3d.png",
"🍬": "Candy/3D/candy_3d.png",
"🍽️": "Fork%20and%20knife%20with%20plate/3D/fork_and_knife_with_plate_3d.png",
"🎁": "Wrapped%20gift/3D/wrapped_gift_3d.png",
"🎈": "Balloon/3D/balloon_3d.png",
"🎉": "Party%20popper/3D/party_popper_3d.png",
"🎒": "Backpack/3D/backpack_3d.png",
"🎯": "Bullseye/3D/bullseye_3d.png",
"🏠": "House/3D/house_3d.png",
"👀": "Eyes/3D/eyes_3d.png",
"👁️": "Eye/3D/eye_3d.png",
"👂": "Ear/Default/3D/ear_3d_default.png",
"👃": "Nose/Default/3D/nose_3d_default.png",
"👆": "Backhand%20index%20pointing%20up/Default/3D/backhand_index_pointing_up_3d_default.png",
"👉": "Backhand%20index%20pointing%20right/Default/3D/backhand_index_pointing_right_3d_default.png",
"👍": "Thumbs%20up/Default/3D/thumbs_up_3d_default.png",
"👏": "Clapping%20hands/Default/3D/clapping_hands_3d_default.png",
"👖": "Jeans/3D/jeans_3d.png",
"👟": "Running%20shoe/3D/running_shoe_3d.png",
"👦": "Boy/Default/3D/boy_3d_default.png",
"👧": "Girl/Default/3D/girl_3d_default.png",
"👩": "Woman/Default/3D/woman_3d_default.png",
"👩‍🏫": "Woman%20teacher/Default/3D/woman_teacher_3d_default.png",
"👵": "Old%20woman/Default/3D/old_woman_3d_default.png",
"💡": "Light%20bulb/3D/light_bulb_3d.png",
"💧": "Droplet/3D/droplet_3d.png",
"💪": "Flexed%20biceps/Default/3D/flexed_biceps_3d_default.png",
"💺": "Seat/3D/seat_3d.png",
"📅": "Calendar/3D/calendar_3d.png",
"📖": "Open%20book/3D/open_book_3d.png",
"📚": "Books/3D/books_3d.png",
"📱": "Mobile%20phone/3D/mobile_phone_3d.png",
"📷": "Camera/3D/camera_3d.png",
"🔔": "Bell/3D/bell_3d.png",
"🔢": "Input%20numbers/3D/input_numbers_3d.png",
"🗣️": "Speaking%20head/3D/speaking_head_3d.png",
"😁": "Beaming%20face%20with%20smiling%20eyes/3D/beaming_face_with_smiling_eyes_3d.png",
"😄": "Grinning%20face%20with%20smiling%20eyes/3D/grinning_face_with_smiling_eyes_3d.png",
"😊": "Smiling%20face%20with%20smiling%20eyes/3D/smiling_face_with_smiling_eyes_3d.png",
"😌": "Relieved%20face/3D/relieved_face_3d.png",
"😟": "Worried%20face/3D/worried_face_3d.png",
"😠": "Angry%20face/3D/angry_face_3d.png",
"😢": "Crying%20face/3D/crying_face_3d.png",
"😣": "Persevering%20face/3D/persevering_face_3d.png",
"😨": "Fearful%20face/3D/fearful_face_3d.png",
"😮": "Face%20with%20open%20mouth/3D/face_with_open_mouth_3d.png",
"😮‍💨": "Face%20exhaling/3D/face_exhaling_3d.png",
"😰": "Anxious%20face%20with%20sweat/3D/anxious_face_with_sweat_3d.png",
"😴": "Sleeping%20face/3D/sleeping_face_3d.png",
"😷": "Face%20with%20medical%20mask/3D/face_with_medical_mask_3d.png",
"🙂": "Slightly%20smiling%20face/3D/slightly_smiling_face_3d.png",
"🙋": "Person%20raising%20hand/Default/3D/person_raising_hand_3d_default.png",
"🙌": "Raising%20hands/Default/3D/raising_hands_3d_default.png",
"🙏": "Folded%20hands/Default/3D/folded_hands_3d_default.png",
"🚧": "Construction/3D/construction_3d.png",
"🚫": "Prohibited/3D/prohibited_3d.png",
"🚶": "Person%20walking/Default/3D/person_walking_3d_default.png",
"🚽": "Toilet/3D/toilet_3d.png",
"🚿": "Shower/3D/shower_3d.png",
"🛁": "Bathtub/3D/bathtub_3d.png",
"🟣": "Purple%20circle/3D/purple_circle_3d.png",
"🟨": "Yellow%20square/3D/yellow_square_3d.png",
"🤝": "Handshake/3D/handshake_3d.png",
"🤢": "Nauseated%20face/3D/nauseated_face_3d.png",
"🤫": "Shushing%20face/3D/shushing_face_3d.png",
"🤲": "Palms%20up%20together/Default/3D/palms_up_together_3d_default.png",
"🤸": "Person%20cartwheeling/Default/3D/person_cartwheeling_3d_default.png",
"🥤": "Cup%20with%20straw/3D/cup_with_straw_3d.png",
"🥵": "Hot%20face/3D/hot_face_3d.png",
"🥶": "Cold%20face/3D/cold_face_3d.png",
"🦷": "Tooth/3D/tooth_3d.png",
"🧍": "Person%20standing/Default/3D/person_standing_3d_default.png",
"🧒": "Child/Default/3D/child_3d_default.png",
"🧦": "Socks/3D/socks_3d.png",
"🧩": "Puzzle%20piece/3D/puzzle_piece_3d.png",
"🧸": "Teddy%20bear/3D/teddy_bear_3d.png",
"🧹": "Broom/3D/broom_3d.png",
"🧼": "Soap/3D/soap_3d.png",
"🪑": "Chair/3D/chair_3d.png",
"↔": "Left-right%20arrow/3D/left-right_arrow_3d.png",
"👕": "T-shirt/3D/t-shirt_3d.png",
"😡": "Pouting%20face/3D/pouting_face_3d.png",
"🙅": "Person%20gesturing%20no/Default/3D/person_gesturing_no_3d_default.png",
"🙆": "Person%20gesturing%20ok/Default/3D/person_gesturing_ok_3d_default.png",
"🤕": "Face%20with%20head-bandage/3D/face_with_head-bandage_3d.png",
"🤗": "Hugging%20face/3D/hugging_face_3d.png"
};
const FLUENT_RE = (() => {
  const keys = new Set();
  Object.keys(FLUENT_MAP).forEach((k) => { keys.add(k); keys.add(k.replace(/\uFE0F/g, "")); });
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp("(?:" + [...keys].filter(Boolean).sort((a, b) => b.length - a.length).map(esc).join("|") + ")\uFE0F?", "g");
})();
function fluentUrl(ch) {
  const k = FLUENT_MAP[ch] || FLUENT_MAP[ch.replace(/\uFE0F/g, "")] || FLUENT_MAP[ch.replace(/\uFE0F/g, "") + "\uFE0F"];
  return k ? FLUENT_BASE + k : null;
}
const FLUENT_IMG_SCALE = 1.7; // 그림 크기(글자 크기의 몇 배): 아이가 보는 카드 그림을 또렷하게
const FLUENT_IMG_STYLE = { height: FLUENT_IMG_SCALE + "em", width: FLUENT_IMG_SCALE + "em", verticalAlign: "-0.45em", objectFit: "contain", display: "inline-block" };
function emojifyText(str) {
  if (typeof str !== "string" || !FLUENT_RE.test(str)) { FLUENT_RE.lastIndex = 0; return str; }
  FLUENT_RE.lastIndex = 0;
  const out = []; let last = 0; let m; let i = 0;
  while ((m = FLUENT_RE.exec(str))) {
    const url = fluentUrl(m[0]);
    if (!url) continue;
    if (m.index > last) out.push(str.slice(last, m.index));
    out.push(<img key={"fe" + (i++)} src={url} alt={m[0]} draggable={false} style={FLUENT_IMG_STYLE} />);
    last = m.index + m[0].length;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}
// 카드 안의 글자 속 이모지를 그림으로 바꾼다 (화면용)
function emojify(node) {
  if (typeof node === "string") return emojifyText(node);
  if (Array.isArray(node)) return node.map(emojify);
  if (React.isValidElement(node) && node.props && node.props.children !== undefined && typeof node.props.children !== "function") {
    return React.cloneElement(node, undefined, React.Children.map(node.props.children, emojify));
  }
  return node;
}
// PDF용: HTML 글 속 이모지를 그림 태그로
function emojifyHtml(html) {
  return String(html || "").replace(FLUENT_RE, (ch) => {
    const url = fluentUrl(ch);
    return url ? `<img src="${url}" alt="${ch}" style="height:${FLUENT_IMG_SCALE}em;width:${FLUENT_IMG_SCALE}em;vertical-align:-0.45em;object-fit:contain;display:inline-block;"/>` : ch;
  });
}

// 한 줄에 놓인 칸들의 높이를 맞춘다 (그림 크기가 달라도 칸이 들쭉날쭉하지 않게)
const VC_STYLE = "<style>.vc td{height:1px}.vc td>div:only-child{height:100%;box-sizing:border-box}</style>";
// 카드 목록 + 저작권 줄: 마지막 카드와 저작권 줄을 한 덩어리로 묶어, 저작권 줄만 다음 장으로 넘어가 빈 장이 생기지 않게 한다 (원장 승인 2026-12-08)
const PRINT_FOOT = `<div class="foot" style="margin-top:18px">${"© 검단ABA언어행동연구소 (민다혜). All rights reserved."}</div>`;
function cardsWithFootHtml(cards, esc, noteMode) {
  const html = cards.map((card) => visualCardToHtml(card, esc, noteMode));
  return html.slice(0, -1).join("") + `<div style="break-inside:avoid;page-break-inside:avoid;">${html[html.length - 1] || ""}${PRINT_FOOT}</div>`;
}
function visualCardToHtml(card, esc, noteMode) {
  const note = noteMode === "parent" ? card.use : noteMode === "expert" ? card.useX : null;
  const raw = noteMode === "parent" ? visualCardToHtmlRaw(card, esc).replace(" (PECS 1단계)", "") : visualCardToHtmlRaw(card, esc); // 부모님용에는 전문용어 빼기
  return `<div class="vc" style="break-inside:avoid;page-break-inside:avoid;">${VC_STYLE}${emojifyHtml(raw)}${note ? `<div style="font-size:12px;color:#6B5A5F;line-height:1.6;margin:-4px 4px 10px;padding:6px 10px;background:#FFF8F0;border-radius:8px;break-inside:avoid;">▸ ${esc(note)}</div>` : ""}</div>`;
}
function visualCardToHtmlRaw(card, esc) {
  // 헤더 바 있는 프레임 (화면 CardFrame과 통일)
  const frame = (inner, accent = "#D4728A", bodyBg = "#FFF0F3") =>
    `<div style="border:2px solid ${accent}33;border-radius:16px;overflow:hidden;margin:10px 0;break-inside:avoid;">
      <div style="background:${accent};color:#fff;font-size:13px;font-weight:800;padding:8px 14px;">${esc(card.title)}</div>
      <div style="padding:12px;background:${bodyBg};">${inner}</div></div>`;

  if (card.type === "sequence") {
    const cols = ["#5B8BB5", "#7BB07B", "#C99A4B", "#9B7BB5"];
    const cells = card.steps.map((st, i) => {
      const c = cols[i % cols.length];
      const label = typeof st === "string" ? st : st.label;
      const emoji = typeof st === "string" ? "" : (st.emoji || "");
      const emojiHtml = emoji ? `<div style="font-size:24px;line-height:1;margin-bottom:4px;">${emoji}</div>` : "";
      return `<td style="border:2px solid ${c};background:#fff;border-radius:12px;padding:0;text-align:center;overflow:hidden;">
        <div style="background:${c};color:#fff;font-size:10px;font-weight:700;padding:3px 0;">${i + 1}단계</div>
        <div style="padding:11px 6px;">${emojiHtml}<div style="font-weight:800;font-size:13px;color:#3A2C30;">${esc(label)}</div></div></td>` +
      (i < card.steps.length - 1 ? `<td style="border:none;text-align:center;color:#D4728A;font-size:18px;width:22px;">&#8594;</td>` : "");
    }).join("");
    return frame(`<table style="border-collapse:separate;width:100%;"><tr>${cells}</tr></table>`);
  }
  if (card.type === "strip") {
    const n = card.items.length;
    const cols = n === 1 ? 1 : n === 2 ? 2 : n === 4 ? 2 : 3;
    const big = n === 1;
    const tiles = card.items.map((it, i) => {
      const label = typeof it === "string" ? it : it.label;
      const emoji = typeof it === "string" ? "" : it.emoji;
      const icon = (typeof it === "string" || !it.icon) ? "" : cardIconSvg(it.icon);
      const iconHtml = emoji ? `<span style="font-size:${big ? 60 : 36}px;line-height:1;">${emoji}</span>` : (icon || `<span style="color:#D4728A;font-weight:800;font-size:22px;">${i + 1}</span>`);
      return `<td style="width:${Math.floor(100 / cols)}%;padding:5px;vertical-align:top;">
        <div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:${big ? "34px 6px" : "14px 6px"};text-align:center;">
          <div style="height:${big ? 104 : 64}px;margin-bottom:${big ? 12 : 6}px;display:flex;align-items:center;justify-content:center;">${iconHtml}</div>
          <div style="font-size:${big ? 19 : 14}px;font-weight:800;color:#3A2C30;line-height:1.35;">${esc(label)}</div>
        </div></td>`;
    });
    let rows = "";
    for (let i = 0; i < tiles.length; i += cols) {
      rows += `<tr>${tiles.slice(i, i + cols).join("")}</tr>`;
    }
    return frame(`<table style="border-collapse:collapse;width:100%;">${rows}</table>`);
  }
  if (card.type === "choice") {
    const palette = [["#5B8BB5", "#EEF3FB"], ["#C99A4B", "#FBF6EC"]];
    const cols = card.options.map((op, i) => {
      const label = typeof op === "string" ? op : op.label;
      const emoji = typeof op === "string" ? "" : (op.emoji || "");
      const icon = (typeof op === "string" || !op.icon) ? "" : cardIconSvg(op.icon);
      const inner = emoji ? `<span style="font-size:34px;line-height:1;">${emoji}</span>` : icon;
      const [c, bg] = palette[i % 2];
      return `<td style="width:50%;background:${bg};border:2px solid ${c}55;border-radius:14px;overflow:hidden;vertical-align:top;">
        <div style="background:${c};color:#fff;font-size:12.5px;font-weight:800;text-align:center;padding:6px 4px;">${esc(label)}</div>
        <div style="text-align:center;padding:14px 6px;min-height:38px;">${inner}</div></td>`;
    }).join(`<td style="width:10px;border:none;"></td>`);
    return frame(`<table style="border-collapse:separate;width:100%;"><tr>${cols}</tr></table>`);
  }
  if (card.type === "token") {
    const dots = Array.from({ length: card.count }).map(() =>
      `<span style="display:inline-block;width:38px;height:38px;border:2px dashed #E89AAC;border-radius:11px;color:#F0C0CC;text-align:center;line-height:36px;font-size:18px;margin:3px;">&#9733;</span>`
    ).join("");
    return frame(`<div style="text-align:center;">${dots}<span style="font-size:20px;color:#D4728A;margin:0 6px;">&#8594;</span><span style="display:inline-block;width:46px;height:46px;background:#FFF0F3;border:2px solid #F5A0B1;border-radius:11px;text-align:center;line-height:44px;font-size:24px;">&#127873;</span><div style="font-size:12px;font-weight:700;color:#C4557A;margin-top:8px;">${card.count}개 모으면 좋아하는 활동!</div></div>`);
  }
  if (card.type === "voicemeter") {
    return frame(`<div><div style="display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #2ED4C4;border-radius:14px;padding:8px 12px;margin-bottom:6px;"><div style="width:40px;height:40px;border-radius:50%;background:#2ED4C4;color:#fff;font-weight:900;font-size:20px;text-align:center;line-height:40px;flex-shrink:0;">0</div><div style="flex-shrink:0;"><span style="display:inline-block;width:5px;height:6px;border-radius:1.5px;background:#2ED4C4;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:11px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:16px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:21px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:26px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span></div><div style="margin-left:4px;"><div style="font-size:17px;font-weight:800;color:#D4728A;">조용히</div><div style="font-size:12.5px;color:#888;">소리 안 내기</div></div></div><div style="display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #3FA0FF;border-radius:14px;padding:8px 12px;margin-bottom:6px;"><div style="width:40px;height:40px;border-radius:50%;background:#3FA0FF;color:#fff;font-weight:900;font-size:20px;text-align:center;line-height:40px;flex-shrink:0;">1</div><div style="flex-shrink:0;"><span style="display:inline-block;width:5px;height:6px;border-radius:1.5px;background:#3FA0FF;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:11px;border-radius:1.5px;background:#3FA0FF;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:16px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:21px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:26px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span></div><div style="margin-left:4px;"><div style="font-size:17px;font-weight:800;color:#D4728A;">속삭임</div><div style="font-size:12.5px;color:#888;">비밀 얘기</div></div></div><div style="display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #3FC66B;border-radius:14px;padding:8px 12px;margin-bottom:6px;"><div style="width:40px;height:40px;border-radius:50%;background:#3FC66B;color:#fff;font-weight:900;font-size:20px;text-align:center;line-height:40px;flex-shrink:0;">2</div><div style="flex-shrink:0;"><span style="display:inline-block;width:5px;height:6px;border-radius:1.5px;background:#3FC66B;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:11px;border-radius:1.5px;background:#3FC66B;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:16px;border-radius:1.5px;background:#3FC66B;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:21px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:26px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span></div><div style="margin-left:4px;"><div style="font-size:17px;font-weight:800;color:#D4728A;">작은 소리</div><div style="font-size:12.5px;color:#888;">짝꿍이랑</div></div></div><div style="display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #FFCB2E;border-radius:14px;padding:8px 12px;margin-bottom:6px;"><div style="width:40px;height:40px;border-radius:50%;background:#FFCB2E;color:#fff;font-weight:900;font-size:20px;text-align:center;line-height:40px;flex-shrink:0;">3</div><div style="flex-shrink:0;"><span style="display:inline-block;width:5px;height:6px;border-radius:1.5px;background:#FFCB2E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:11px;border-radius:1.5px;background:#FFCB2E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:16px;border-radius:1.5px;background:#FFCB2E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:21px;border-radius:1.5px;background:#FFCB2E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:26px;border-radius:1.5px;background:#ECE2E8;vertical-align:bottom;margin-right:2px;"></span></div><div style="margin-left:4px;"><div style="font-size:17px;font-weight:800;color:#D4728A;">보통 소리</div><div style="font-size:12.5px;color:#888;">수업 발표</div></div></div><div style="display:flex;align-items:center;gap:12px;background:#fff;border:2px solid #FF5A6E;border-radius:14px;padding:8px 12px;margin-bottom:6px;"><div style="width:40px;height:40px;border-radius:50%;background:#FF5A6E;color:#fff;font-weight:900;font-size:20px;text-align:center;line-height:40px;flex-shrink:0;">4</div><div style="flex-shrink:0;"><span style="display:inline-block;width:5px;height:6px;border-radius:1.5px;background:#FF5A6E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:11px;border-radius:1.5px;background:#FF5A6E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:16px;border-radius:1.5px;background:#FF5A6E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:21px;border-radius:1.5px;background:#FF5A6E;vertical-align:bottom;margin-right:2px;"></span><span style="display:inline-block;width:5px;height:26px;border-radius:1.5px;background:#FF5A6E;vertical-align:bottom;margin-right:2px;"></span></div><div style="margin-left:4px;"><div style="font-size:17px;font-weight:800;color:#D4728A;">큰 소리</div><div style="font-size:12.5px;color:#888;">운동장에서</div></div></div></div>`);
  }
  if (card.type === "countdown") {
    return frame(`<div style="text-align:center;padding:6px 0;"><span style="display:inline-block;width:40px;height:40px;border-radius:50%;background:#3FC66B;color:#fff;font-weight:900;font-size:19px;text-align:center;line-height:40px;vertical-align:middle;">5</span><span style="color:#F5A0B1;font-size:18px;font-weight:900;margin:0 5px;vertical-align:middle;">&#8250;</span><span style="display:inline-block;width:44px;height:44px;border-radius:50%;background:#2ED4C4;color:#fff;font-weight:900;font-size:20px;text-align:center;line-height:44px;vertical-align:middle;">4</span><span style="color:#F5A0B1;font-size:18px;font-weight:900;margin:0 5px;vertical-align:middle;">&#8250;</span><span style="display:inline-block;width:48px;height:48px;border-radius:50%;background:#3FA0FF;color:#fff;font-weight:900;font-size:22px;text-align:center;line-height:48px;vertical-align:middle;">3</span><span style="color:#F5A0B1;font-size:18px;font-weight:900;margin:0 5px;vertical-align:middle;">&#8250;</span><span style="display:inline-block;width:52px;height:52px;border-radius:50%;background:#FF8A3D;color:#fff;font-weight:900;font-size:24px;text-align:center;line-height:52px;vertical-align:middle;">2</span><span style="color:#F5A0B1;font-size:18px;font-weight:900;margin:0 5px;vertical-align:middle;">&#8250;</span><span style="display:inline-block;width:56px;height:56px;border-radius:50%;background:#FF5A6E;color:#fff;font-weight:900;font-size:26px;text-align:center;line-height:56px;vertical-align:middle;">1</span><div style="margin-top:14px;"><span style="display:inline-block;background:#F5A0B1;color:#fff;font-weight:800;font-size:16px;padding:9px 22px;border-radius:14px;">다음 활동!</span></div></div>`);
  }
  if (card.type === "traffic") {
    return frame(`<table style="width:100%;border-collapse:collapse;"><tr><td style="width:90px;vertical-align:middle;"><div style="background:#3A3A46;border-radius:22px;padding:6px 0;width:76px;margin:0 auto;"><div style="width:56px;height:56px;border-radius:50%;background:#FF5A6E;color:#fff;font-weight:900;font-size:15px;text-align:center;line-height:56px;margin:8px auto;">멈춰</div><div style="width:56px;height:56px;border-radius:50%;background:#FFCB2E;color:#fff;font-weight:900;font-size:15px;text-align:center;line-height:56px;margin:8px auto;">생각</div><div style="width:56px;height:56px;border-radius:50%;background:#3FC66B;color:#fff;font-weight:900;font-size:15px;text-align:center;line-height:56px;margin:8px auto;">행동</div></div></td><td style="vertical-align:middle;padding-left:16px;"><div style="margin-bottom:16px;"><div style="font-size:19px;font-weight:900;color:#D4728A;">멈춰</div><div style="font-size:14px;color:#5A5A66;">잠깐 멈춰요</div></div><div style="margin-bottom:16px;"><div style="font-size:19px;font-weight:900;color:#D4728A;">생각</div><div style="font-size:14px;color:#5A5A66;">어떻게 할까?</div></div><div style="margin-bottom:16px;"><div style="font-size:19px;font-weight:900;color:#D4728A;">행동</div><div style="font-size:14px;color:#5A5A66;">좋은 선택!</div></div></td></tr></table>`);
  }
  if (card.type === "progressbar") {
    return frame(`<div><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:20%;height:52px;border:2px dashed #F5A0B1;text-align:center;font-size:26px;font-weight:900;color:#F0DDE6;">1</td><td style="width:20%;height:52px;border:2px dashed #F5A0B1;border-left:none;text-align:center;font-size:26px;font-weight:900;color:#F0DDE6;">2</td><td style="width:20%;height:52px;border:2px dashed #F5A0B1;border-left:none;text-align:center;font-size:26px;font-weight:900;color:#F0DDE6;">3</td><td style="width:20%;height:52px;border:2px dashed #F5A0B1;border-left:none;text-align:center;font-size:26px;font-weight:900;color:#F0DDE6;">4</td><td style="width:20%;height:52px;border:2px dashed #F5A0B1;border-left:none;text-align:center;font-size:26px;font-weight:900;color:#F0DDE6;">5</td></tr></table><div style="font-size:13px;color:#5A5A66;margin-top:8px;">&#8594; 하나 끝낼 때마다 칸을 색칠하거나 스티커로 채워요</div><div style="text-align:center;font-size:17px;font-weight:900;color:#3FC66B;margin-top:6px;">${esc(card.done || "다 채우면 끝! 참 잘했어요")}</div></div>`);
  }
  if (card.type === "volcano") {
    return frame(`<table style="width:100%;border-collapse:collapse;"><tr><td style="vertical-align:middle;width:150px;text-align:center;"><svg width="150" height="168" viewBox="0 0 150 178" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF6F8"/><stop offset="1" stop-color="#FFF0F3"/></linearGradient><filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-color="#A88A64" flood-opacity="0.25"/></filter></defs><ellipse cx="75" cy="158" rx="66" ry="9" fill="#E8D5C0" opacity="0.5"/><path d="M18 156 L54 58 Q62 44 75 44 Q88 44 96 58 L132 156 Z" fill="#CBB392" stroke="#A88A64" stroke-width="2" filter="url(#soft)"/><path d="M54 58 Q62 46 75 46 Q88 46 96 58 L90 70 Q82 62 75 62 Q68 62 60 70 Z" fill="#B89B76" opacity="0.5"/><path d="M22 156 L40 122 L110 122 L128 156 Z" fill="#4CAF63"/><path d="M40 122 L54 92 L96 92 L110 122 Z" fill="#FFCB2E"/><path d="M54 92 L64 66 L86 66 L96 92 Z" fill="#FF8A3D"/><path d="M64 66 L71 50 L79 50 L86 66 Z" fill="#FF5A6E"/><path d="M22 156 L40 122 L110 122 L128 156 Z" fill="none" stroke="#fff" stroke-width="1" opacity="0.35"/><path d="M40 122 L54 92 L96 92 L110 122 Z" fill="none" stroke="#fff" stroke-width="1" opacity="0.35"/><path d="M54 92 L64 66 L86 66 L96 92 Z" fill="none" stroke="#fff" stroke-width="1" opacity="0.35"/><ellipse cx="75" cy="50" rx="15" ry="4.5" fill="#C0392B"/><path d="M62 50 q6 -14 6 -22 M75 49 q0 -18 0 -30 M88 50 q-6 -14 -6 -24" stroke="#FF5A6E" stroke-width="4.5" fill="none" stroke-linecap="round"/><circle cx="68" cy="24" r="4" fill="#FF7A4D"/><circle cx="75" cy="16" r="5" fill="#FF5A6E"/><circle cx="83" cy="22" r="4.2" fill="#FF7A4D"/><circle cx="71" cy="12" r="3" fill="#FFCB2E"/><circle cx="80" cy="10" r="3.2" fill="#FFCB2E"/><circle cx="75" cy="7" r="2.4" fill="#FFE066"/><circle cx="64" cy="30" r="2.2" fill="#FFCB2E"/><circle cx="86" cy="28" r="2.4" fill="#FFCB2E"/></svg></td><td style="vertical-align:middle;padding-left:14px;"><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;"><span style="display:inline-block;width:18px;height:18px;border-radius:5px;background:#FF5A6E;"></span><span style="font-size:15px;font-weight:800;color:#3A2C30;">4. 폭발!</span></div><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;"><span style="display:inline-block;width:18px;height:18px;border-radius:5px;background:#FF8A3D;"></span><span style="font-size:15px;font-weight:800;color:#3A2C30;">3. 화가 나요</span></div><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;"><span style="display:inline-block;width:18px;height:18px;border-radius:5px;background:#FFCB2E;"></span><span style="font-size:15px;font-weight:800;color:#3A2C30;">2. 조금 답답해요</span></div><div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;"><span style="display:inline-block;width:18px;height:18px;border-radius:5px;background:#4CAF63;"></span><span style="font-size:15px;font-weight:800;color:#3A2C30;">1. 괜찮아요</span></div></td></tr></table>`);
  }
  if (card.type === "pinwheel") {
    return frame(`<div style="padding:8px 4px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:34%;text-align:center;vertical-align:middle;"><div style="font-size:52px;line-height:1;">🌬️</div><div style="font-size:12px;color:#888;font-weight:700;margin-top:2px;">후~ 불어요</div></td><td style="width:30%;text-align:center;vertical-align:middle;"><svg width="92" height="110" viewBox="0 0 92 118" xmlns="http://www.w3.org/2000/svg"><path d="M46 52 L74 24 A40 40 0 0 1 74 80 Z" fill="#FF9DBB" stroke="#fff" stroke-width="2.5"/><path d="M46 52 L74 80 A40 40 0 0 1 18 80 Z" fill="#8AC7FF" stroke="#fff" stroke-width="2.5"/><path d="M46 52 L18 80 A40 40 0 0 1 18 24 Z" fill="#FFD966" stroke="#fff" stroke-width="2.5"/><path d="M46 52 L18 24 A40 40 0 0 1 74 24 Z" fill="#7BE89B" stroke="#fff" stroke-width="2.5"/><circle cx="46" cy="52" r="8" fill="#9B6BFF" stroke="#fff" stroke-width="2.5"/><rect x="43" y="92" width="6" height="24" rx="3" fill="#B0784A"/></svg></td><td style="width:36%;vertical-align:middle;"><div style="font-size:12.5px;font-weight:800;color:#D4728A;margin-bottom:5px;">숨 길이</div><div style="display:flex;gap:3px;align-items:flex-end;"><div style="width:16%;height:14px;background:#FFD9E4;border-radius:3px;"></div><div style="width:16%;height:20px;background:#FFC2D5;border-radius:3px;"></div><div style="width:16%;height:26px;background:#FF9DBB;border-radius:3px;"></div><div style="width:16%;height:32px;background:#F5A0B1;border-radius:3px;"></div><div style="width:16%;height:38px;background:#E8829A;border-radius:3px;"></div></div><div style="display:flex;justify-content:space-between;font-size:10px;color:#999;margin-top:3px;"><span>짧게</span><span>아주 길게!</span></div></td></tr></table><div style="text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:10px;">길게 불수록 바람개비가 오래 돌아요</div></div>`);
  }
  if (card.type === "distance") {
    return frame(`<div style="padding:6px 2px;"><div style="display:flex;align-items:center;background:#fff;border:2.5px solid #FF5A6E;border-radius:14px;padding:8px 14px;margin-bottom:7px;"><div style="flex:1;font-size:28px;line-height:1;letter-spacing:-6px;">🧒👦</div><div style="text-align:right;"><div style="font-size:15px;font-weight:800;color:#3A2C30;">너무 가까워요</div><div style="font-size:11px;color:#888;">뒤로 한 걸음</div></div></div><div style="display:flex;align-items:center;background:#fff;border:2.5px solid #3FC66B;border-radius:14px;padding:8px 14px;margin-bottom:7px;"><div style="flex:1;font-size:28px;line-height:1;letter-spacing:10px;">🧒👦</div><div style="text-align:right;"><div style="font-size:15px;font-weight:800;color:#3A2C30;">딱 좋아요</div><div style="font-size:11px;color:#888;">이 정도!</div></div></div><div style="display:flex;align-items:center;background:#fff;border:2.5px solid #3FA0FF;border-radius:14px;padding:8px 14px;margin-bottom:7px;"><div style="flex:1;font-size:28px;line-height:1;letter-spacing:46px;">🧒👦</div><div style="text-align:right;"><div style="font-size:15px;font-weight:800;color:#3A2C30;">너무 멀어요</div><div style="font-size:11px;color:#888;">조금 가까이</div></div></div><div style="text-align:center;font-size:12.5px;color:#888;margin-top:6px;">친구와 알맞은 거리를 지켜요</div></div>`);
  }
  if (card.type === "turntable") {
    return frame(`<div style="padding:8px 2px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="text-align:center;vertical-align:top;width:25%;"><div style="font-size:20px;color:#9B6BFF;line-height:1;margin-bottom:2px;">▼</div><div style="display:inline-block;font-size:40px;line-height:1;border-radius:50%;box-shadow:0 0 0 3px #9B6BFF;">🧒</div><div style="width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;"></div><div style="font-size:11px;font-weight:800;color:#9B6BFF;margin-top:2px;">지금 차례!</div></td><td style="text-align:center;vertical-align:top;width:25%;"><div style="height:22px;"></div><div style="display:inline-block;font-size:40px;line-height:1;border-radius:50%;">👧</div><div style="width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;"></div><div style="height:15px;"></div></td><td style="text-align:center;vertical-align:top;width:25%;"><div style="height:22px;"></div><div style="display:inline-block;font-size:40px;line-height:1;border-radius:50%;">👦</div><div style="width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;"></div><div style="height:15px;"></div></td><td style="text-align:center;vertical-align:top;width:25%;"><div style="height:22px;"></div><div style="display:inline-block;font-size:40px;line-height:1;border-radius:50%;">🧒</div><div style="width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;"></div><div style="height:15px;"></div></td></tr></table><div style="text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:8px;">화살표가 가리키는 사람이 차례예요</div><div style="text-align:center;font-size:11px;color:#8A7A80;margin-top:2px;">빈칸에 이름 쓰기</div></div>`);
  }
  if (card.type === "syllable") {
    return frame(`<div style="text-align:center;"><svg width="100%" viewBox="0 0 440 116" xmlns="http://www.w3.org/2000/svg"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#D4728A" flood-opacity="0.18"/></filter></defs><circle cx="56" cy="34" r="24" fill="#FF9DBB" filter="url(#sh)"/><ellipse cx="48" cy="27" rx="8" ry="5" fill="#fff" opacity="0.4"/><circle cx="56" cy="34" r="14" fill="#fff" opacity="0.55"/><circle cx="97" cy="34" r="3.5" fill="#F5A0B1"/><circle cx="138" cy="34" r="24" fill="#8AC7FF" filter="url(#sh)"/><ellipse cx="130" cy="27" rx="8" ry="5" fill="#fff" opacity="0.4"/><circle cx="138" cy="34" r="14" fill="#fff" opacity="0.55"/><circle cx="179" cy="34" r="3.5" fill="#F5A0B1"/><circle cx="220" cy="34" r="24" fill="#FFD966" filter="url(#sh)"/><ellipse cx="212" cy="27" rx="8" ry="5" fill="#fff" opacity="0.4"/><circle cx="220" cy="34" r="14" fill="#fff" opacity="0.55"/><circle cx="261" cy="34" r="3.5" fill="#F5A0B1"/><circle cx="302" cy="34" r="24" fill="#7BE89B" filter="url(#sh)"/><ellipse cx="294" cy="27" rx="8" ry="5" fill="#fff" opacity="0.4"/><circle cx="302" cy="34" r="14" fill="#fff" opacity="0.55"/><circle cx="343" cy="34" r="3.5" fill="#F5A0B1"/><circle cx="384" cy="34" r="24" fill="#C9AEFF" filter="url(#sh)"/><ellipse cx="376" cy="27" rx="8" ry="5" fill="#fff" opacity="0.4"/><circle cx="384" cy="34" r="14" fill="#fff" opacity="0.55"/><text x="220" y="80" font-family="Noto Sans CJK KR" font-weight="800" font-size="14" fill="#D4728A" text-anchor="middle">빈 동그라미에 목표 단어를 한 글자씩 써넣으세요</text><text x="220" y="104" font-family="Noto Sans CJK KR" font-size="13" fill="#888" text-anchor="middle">하나씩 짚으며 또박또박 · 음절 추가 방지</text></svg></div>`);
  }
  if (card.type === "slidewindow") {
    return frame(`<div style="text-align:center;"><svg width="100%" viewBox="0 0 440 330" xmlns="http://www.w3.org/2000/svg"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#D4728A" flood-opacity="0.18"/></filter></defs><g font-family="Noto Sans CJK KR"> <!-- 예시1: 2음절 --> <text x="18" y="46" font-weight="800" font-size="14" fill="#D4728A">2음절</text> <rect x="96" y="20" width="326" height="44" rx="12" fill="#FFF0F3" stroke="#F5A0B1" stroke-width="2"/> <circle cx="128" cy="42" r="14" fill="#7BC47F"/><circle cx="170" cy="42" r="14" fill="#E8829A"/> <rect x="196" y="22" width="224" height="40" rx="10" fill="#F5A0B1" opacity="0.92"/> <rect x="196" y="22" width="224" height="40" rx="10" fill="none" stroke="#E07A93" stroke-width="1.5" opacity="0.5"/> <path d="M210 34 l-8 8 8 8 M204 42 h20" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/> <text x="320" y="47" font-weight="700" font-size="12" fill="#fff" text-anchor="middle">덮개로 가림</text> <!-- 예시2: 4음절 --> <text x="18" y="118" font-weight="800" font-size="14" fill="#D4728A">4음절</text> <rect x="96" y="92" width="326" height="44" rx="12" fill="#FFF0F3" stroke="#F5A0B1" stroke-width="2"/> <circle cx="128" cy="114" r="14" fill="#7BC47F"/><circle cx="170" cy="114" r="14" fill="#E8829A"/><circle cx="212" cy="114" r="14" fill="#C96A82"/><circle cx="254" cy="114" r="14" fill="#E8829A"/> <rect x="280" y="94" width="140" height="40" rx="10" fill="#F5A0B1" opacity="0.92"/> <rect x="280" y="94" width="140" height="40" rx="10" fill="none" stroke="#E07A93" stroke-width="1.5" opacity="0.5"/> <path d="M294 106 l-8 8 8 8 M288 114 h20" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/> <!-- 예시3: 6음절 (덮개 없음) --> <text x="18" y="190" font-weight="800" font-size="14" fill="#D4728A">6음절</text> <rect x="96" y="164" width="326" height="44" rx="12" fill="#FFF0F3" stroke="#F5A0B1" stroke-width="2"/> <circle cx="128" cy="186" r="14" fill="#7BC47F"/><circle cx="170" cy="186" r="14" fill="#E8829A"/><circle cx="212" cy="186" r="14" fill="#C96A82"/><circle cx="254" cy="186" r="14" fill="#E8829A"/><circle cx="296" cy="186" r="14" fill="#C96A82"/><circle cx="338" cy="186" r="14" fill="#D9506E"/> <text x="220" y="224" font-size="13" fill="#5A5A66" text-anchor="middle">덮개를 좌우로 밀어 필요한 음절 수만큼만 보여요</text> <!-- 오려 쓰는 덮개 --> <text x="18" y="258" font-weight="800" font-size="13" fill="#888">✂ 오려 쓰는 덮개</text> <rect x="18" y="266" width="404" height="52" rx="10" fill="#F5A0B1" stroke="#D4728A" stroke-width="1.5" stroke-dasharray="6 4"/> <!-- 왼쪽: 창문(오려낼 구멍) --> <rect x="30" y="276" width="150" height="32" rx="7" fill="#fff" stroke="#E07A93" stroke-width="1.5" stroke-dasharray="5 3"/> <text x="105" y="296" font-weight="700" font-size="11.5" fill="#D4728A" text-anchor="middle">창문 (여기 오려내기)</text> <!-- 오른쪽: 가리는 분홍부분 --> <text x="300" y="288" font-weight="700" font-size="11.5" fill="#fff" text-anchor="middle">이쪽이 동그라미를</text> <text x="300" y="304" font-weight="700" font-size="11.5" fill="#fff" text-anchor="middle">가려줍니다</text> </g></svg></div>`);
  }
  if (card.type === "pecs") {
    return frame(`<div style="padding:8px 4px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="text-align:center;vertical-align:middle;width:19%;"><div style="font-size:44px;line-height:1;">🧒</div><div style="font-size:13px;font-weight:800;color:#D4728A;margin-top:4px;">아이</div></td><td style="text-align:center;vertical-align:middle;width:20%;"><div style="display:inline-block;background:#fff;border:2.5px solid #F5A0B1;border-radius:9px;padding:7px 6px;box-shadow:0 2px 6px rgba(212,114,138,0.18);"><div style="font-size:26px;line-height:1;">🍪</div></div><div style="font-size:11px;font-weight:700;color:#888;margin-top:4px;">그림카드</div></td><td style="text-align:center;vertical-align:middle;width:22%;"><div style="font-size:12px;font-weight:800;color:#4CAF63;margin-bottom:2px;">건네요</div><div style="font-size:30px;color:#4CAF63;line-height:1;font-weight:900;">→</div></td><td style="text-align:center;vertical-align:middle;width:19%;"><div style="font-size:44px;line-height:1;">👩‍🏫</div><div style="font-size:13px;font-weight:800;color:#D4728A;margin-top:4px;">어른</div></td><td style="text-align:center;vertical-align:middle;width:20%;"><div style="font-size:40px;line-height:1;">🍪</div><div style="font-size:11px;font-weight:700;color:#E0A800;margin-top:4px;">간식</div></td></tr></table><div style="text-align:center;font-size:14px;font-weight:800;color:#D4728A;margin-top:12px;">그림카드를 건네면 원하는 것을 받아요</div><div style="text-align:center;font-size:12px;color:#888;margin-top:4px;">그림카드로 요청하기 (PECS 1단계)</div></div>`);
  }
  if (card.type === "callcard") {
    return frame(`<div style="padding:10px 4px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="text-align:center;vertical-align:middle;width:26%;"><div style="font-size:48px;line-height:1;">🙋</div></td><td style="text-align:center;vertical-align:middle;width:16%;"><div style="font-size:30px;color:#4CAF63;font-weight:900;line-height:1;">→</div></td><td style="text-align:center;vertical-align:middle;width:58%;"><div style="display:inline-flex;align-items:center;gap:8px;background:#fff;border:2.5px solid #F5A0B1;border-radius:16px;padding:10px 16px;box-shadow:0 2px 8px rgba(212,114,138,0.18);"><span style="min-width:52px;border-bottom:3px dashed #F5A0B1;font-size:20px;font-weight:900;color:#D4728A;text-align:center;padding-bottom:2px;">○○</span><span style="font-size:22px;font-weight:900;color:#4CAF63;">오세요!</span></div></td></tr></table><div style="text-align:center;font-size:13.5px;font-weight:800;color:#D4728A;margin-top:12px;">○○ 칸에 부를 사람 이름 쓰기</div></div>`);
  }
  if (card.type === "corevocab") {
    return frame(`<div style="padding:6px 2px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">➕</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">더</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">🙏</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">주세요</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">✋</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">그만</div></div></td></tr><tr><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">🙋</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">도와줘</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">⭕</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">네</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">❌</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">아니요</div></div></td></tr></table><div style="text-align:center;font-size:12.5px;color:#888;margin-top:8px;">자주 쓰는 핵심 어휘를 손가락으로 짚어 말해요</div></div>`);
  }
  if (card.type === "sentence") {
    return frame(`<div style="text-align:center;"><svg width="100%" viewBox="0 0 440 160" xmlns="http://www.w3.org/2000/svg"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#D4728A" flood-opacity="0.18"/></filter></defs><rect x="30" y="6" width="48" height="32" rx="9" fill="#D4728A"/><text x="54" y="28" font-family="Noto Sans CJK KR" font-weight="800" font-size="12.5" fill="#fff" text-anchor="middle">1어절</text><rect x="88" y="7" width="64" height="34" rx="10" fill="#fff" stroke="#FF9DBB" stroke-width="2.5" stroke-dasharray="6 4" filter="url(#sh)"/><text x="120" y="31" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F0DDE6" text-anchor="middle">___</text><rect x="30" y="50" width="48" height="32" rx="9" fill="#D4728A"/><text x="54" y="72" font-family="Noto Sans CJK KR" font-weight="800" font-size="12.5" fill="#fff" text-anchor="middle">2어절</text><rect x="88" y="51" width="64" height="34" rx="10" fill="#fff" stroke="#FF9DBB" stroke-width="2.5" stroke-dasharray="6 4" filter="url(#sh)"/><text x="120" y="75" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F0DDE6" text-anchor="middle">___</text><text x="167" y="75" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F5A0B1" text-anchor="middle">+</text><rect x="180" y="51" width="64" height="34" rx="10" fill="#fff" stroke="#8AC7FF" stroke-width="2.5" stroke-dasharray="6 4" filter="url(#sh)"/><text x="212" y="75" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F0DDE6" text-anchor="middle">___</text><rect x="30" y="94" width="48" height="32" rx="9" fill="#D4728A"/><text x="54" y="116" font-family="Noto Sans CJK KR" font-weight="800" font-size="12.5" fill="#fff" text-anchor="middle">3어절</text><rect x="88" y="95" width="64" height="34" rx="10" fill="#fff" stroke="#FF9DBB" stroke-width="2.5" stroke-dasharray="6 4" filter="url(#sh)"/><text x="120" y="119" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F0DDE6" text-anchor="middle">___</text><text x="167" y="119" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F5A0B1" text-anchor="middle">+</text><rect x="180" y="95" width="64" height="34" rx="10" fill="#fff" stroke="#8AC7FF" stroke-width="2.5" stroke-dasharray="6 4" filter="url(#sh)"/><text x="212" y="119" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F0DDE6" text-anchor="middle">___</text><text x="259" y="119" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F5A0B1" text-anchor="middle">+</text><rect x="272" y="95" width="64" height="34" rx="10" fill="#fff" stroke="#FFD966" stroke-width="2.5" stroke-dasharray="6 4" filter="url(#sh)"/><text x="304" y="119" font-family="Noto Sans CJK KR" font-weight="900" font-size="15" fill="#F0DDE6" text-anchor="middle">___</text><text x="220" y="152" font-family="Noto Sans CJK KR" font-size="11.5" fill="#5A5A66" text-anchor="middle">빈 칸에 단어를 채워 점점 길게 (예: 공 → 공 주세요 → 빨간 공 주세요)</text></svg></div>`);
  }
  if (card.type === "relay") {
    return frame(`<div style="padding:8px 4px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:8px;"><tr><td style="width:16%;text-align:center;vertical-align:middle;"><div style="font-size:36px;line-height:1;">🧒</div><div style="font-size:10px;color:#D4728A;font-weight:700;">나</div></td><td style="width:60%;vertical-align:middle;"><div style="background:#FF9DBB;color:#fff;border-radius:16px;border-bottom-left-radius:4px;padding:12px 40px;font-size:14px;font-weight:700;display:inline-block;"></div></td><td style="width:24%;"></td></tr></table><table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:8px;"><tr><td style="width:24%;"></td><td style="width:60%;vertical-align:middle;text-align:right;"><div style="background:#8AC7FF;color:#fff;border-radius:16px;border-bottom-right-radius:4px;padding:12px 40px;font-size:14px;font-weight:700;display:inline-block;"></div></td><td style="width:16%;text-align:center;vertical-align:middle;"><div style="font-size:36px;line-height:1;">👦</div><div style="font-size:10px;color:#5B8BB5;font-weight:700;">친구</div></td></tr></table><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:16%;text-align:center;vertical-align:middle;"><div style="font-size:36px;line-height:1;">🧒</div></td><td style="width:60%;vertical-align:middle;"><div style="background:#FF9DBB;color:#fff;border-radius:16px;border-bottom-left-radius:4px;padding:12px 40px;font-size:14px;font-weight:700;display:inline-block;"></div></td><td style="width:24%;"></td></tr></table><div style="text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:12px;">한 번씩 주고받으며 대화해요 (내 차례 → 친구 차례)</div></div>`);
  }
  if (card.type === "bodysignal") {
    return frame(`<div style="padding:6px 2px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:50%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;"><div style="font-size:34px;line-height:1;flex-shrink:0;">🍚</div><div style="text-align:left;"><div style="font-size:16px;font-weight:800;color:#D4728A;">배고파요</div><div style="font-size:11px;color:#888;">배가 꼬르륵</div></div></div></td><td style="width:50%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;"><div style="font-size:34px;line-height:1;flex-shrink:0;">🥤</div><div style="text-align:left;"><div style="font-size:16px;font-weight:800;color:#D4728A;">목말라요</div><div style="font-size:11px;color:#888;">입이 말라요</div></div></div></td></tr><tr><td style="width:50%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;"><div style="font-size:34px;line-height:1;flex-shrink:0;">😴</div><div style="text-align:left;"><div style="font-size:16px;font-weight:800;color:#D4728A;">피곤해요</div><div style="font-size:11px;color:#888;">눈이 무거워요</div></div></div></td><td style="width:50%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;"><div style="font-size:34px;line-height:1;flex-shrink:0;">🥵</div><div style="text-align:left;"><div style="font-size:16px;font-weight:800;color:#D4728A;">더워요</div><div style="font-size:11px;color:#888;">땀이 나요</div></div></div></td></tr></table><div style="text-align:center;font-size:12.5px;color:#888;margin-top:8px;">몸이 보내는 신호를 알아차리고 말로 표현해요</div></div>`);
  }
  if (card.type === "receptive") {
    return frame(`<div style="padding:6px 2px;"><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">🪑</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">앉아요</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">🧍</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">일어서요</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">👏</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">박수 쳐요</div></div></td></tr><tr><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">🤲</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">주세요</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">👆</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">만져요</div></div></td><td style="width:33%;padding:5px;"><div style="background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);"><div style="font-size:32px;line-height:1;">🤗</div><div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;">이리 와요</div></div></td></tr></table><div style="text-align:center;font-size:12.5px;color:#888;margin-top:8px;">말하는 지시를 듣고 그대로 해요 (지시 따르기)</div></div>`);
  }
  if (card.type === "bodyparts") {
    return frame(`<div style="text-align:center;"><svg width="100%" viewBox="0 0 440 172" xmlns="http://www.w3.org/2000/svg"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#D4728A" flood-opacity="0.18"/></filter></defs><path d="M176 84 q0 -48 44 -48 q44 0 44 48 q-13 -23 -44 -23 q-31 0 -44 23 z" fill="#6B4A2A"/><circle cx="220" cy="90" r="44" fill="#FFE0C4" filter="url(#sh)"/><circle cx="176" cy="90" r="8" fill="#FFE0C4"/><circle cx="264" cy="90" r="8" fill="#FFE0C4"/><ellipse cx="204" cy="82" rx="8" ry="6.5" fill="#fff"/><circle cx="204" cy="82" r="3.5" fill="#3A2C30"/><ellipse cx="236" cy="82" rx="8" ry="6.5" fill="#fff"/><circle cx="236" cy="82" r="3.5" fill="#3A2C30"/><path d="M220 88 q-4 8 0 11 q4 -3 0 -11" fill="#F0B583"/><path d="M206 106 q14 11 28 0" fill="none" stroke="#C0392B" stroke-width="3.5" stroke-linecap="round"/><line x1="192" y1="80" x2="150" y2="66" stroke="#FF5A6E" stroke-width="2"/><rect x="104" y="54" width="44" height="26" rx="13" fill="#FF5A6E"/><text x="126" y="72" font-family="Noto Sans CJK KR" font-weight="900" font-size="14" fill="#fff" text-anchor="middle">눈</text><line x1="248" y1="80" x2="290" y2="66" stroke="#9B6BFF" stroke-width="2"/><rect x="292" y="54" width="44" height="26" rx="13" fill="#9B6BFF"/><text x="314" y="72" font-family="Noto Sans CJK KR" font-weight="900" font-size="14" fill="#fff" text-anchor="middle">귀</text><line x1="196" y1="100" x2="150" y2="120" stroke="#3FA0FF" stroke-width="2"/><rect x="104" y="110" width="44" height="26" rx="13" fill="#3FA0FF"/><text x="126" y="128" font-family="Noto Sans CJK KR" font-weight="900" font-size="14" fill="#fff" text-anchor="middle">코</text><line x1="244" y1="100" x2="290" y2="120" stroke="#3FC66B" stroke-width="2"/><rect x="292" y="110" width="44" height="26" rx="13" fill="#3FC66B"/><text x="314" y="128" font-family="Noto Sans CJK KR" font-weight="900" font-size="14" fill="#fff" text-anchor="middle">입</text><text x="220" y="164" font-family="Noto Sans CJK KR" font-weight="800" font-size="13.5" fill="#D4728A" text-anchor="middle">"눈 어디 있어요?" 물으면 짚어요 (신체 부위)</text></svg></div>`);
  }
  if (card.type === "jointattn") {
    return frame(`<div style="padding:14px 4px;text-align:center;"><div style="display:inline-flex;align-items:center;gap:14px;"><span style="font-size:60px;line-height:1;">👉</span><span style="font-size:64px;line-height:1;">⭐</span></div><div style="font-size:16px;font-weight:800;color:#D4728A;margin-top:14px;">"저기 봐!" 가리키는 곳을 함께 봐요</div><div style="font-size:12.5px;color:#888;margin-top:4px;">선생님이 가리키는 것을 아이도 같이 보기 (공동주의)</div></div>`);
  }
  if (card.type === "eyecontact") {
    return frame(`<div style="padding:14px 4px;text-align:center;"><div style="display:inline-flex;align-items:center;gap:10px;"><span style="font-size:56px;line-height:1;">👩‍🏫</span><span style="font-size:34px;line-height:1;">👀</span><span style="font-size:56px;line-height:1;">🧒</span></div><div style="font-size:16px;font-weight:800;color:#D4728A;margin-top:14px;">"나 봐!" 눈을 마주 봐요</div><div style="font-size:12.5px;color:#888;margin-top:4px;">선생님과 아이가 서로 눈을 보기 (눈맞춤)</div></div>`);
  }
  if (card.type === "imitate") {
    return frame(`<div style="padding:8px 4px;"><div style="display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#888;padding:0 6px 2px;"><span>위: 선생님</span><span>아래: 아이가 따라해요</span></div><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="text-align:center;vertical-align:middle;width:33%;"><div style="font-size:42px;line-height:1.15;">🙌</div><div style="font-size:22px;color:#3FC66B;line-height:1;">↓</div><div style="font-size:42px;line-height:1.15;">🙌</div><div style="font-size:13px;font-weight:800;color:#3A2C30;margin-top:5px;">만세!</div></td><td style="text-align:center;vertical-align:middle;width:33%;"><div style="font-size:42px;line-height:1.15;">🙆</div><div style="font-size:22px;color:#3FC66B;line-height:1;">↓</div><div style="font-size:42px;line-height:1.15;">🙆</div><div style="font-size:13px;font-weight:800;color:#3A2C30;margin-top:5px;">머리 위 동그라미</div></td><td style="text-align:center;vertical-align:middle;width:33%;"><div style="font-size:42px;line-height:1.15;">✌️</div><div style="font-size:22px;color:#3FC66B;line-height:1;">↓</div><div style="font-size:42px;line-height:1.15;">✌️</div><div style="font-size:13px;font-weight:800;color:#3A2C30;margin-top:5px;">브이!</div></td></tr></table><div style="text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:8px;">선생님 동작을 똑같이 따라 해요 (동작 모방)</div></div>`);
  }
  if (card.type === "opposite") {
    return frame(`<div style="padding:6px 2px;"><div style="display:flex;align-items:center;background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:9px 14px;margin-bottom:8px;"><div style="flex:1;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:34px;height:34px;border-radius:50%;background:#FF8A3D;vertical-align:middle;"></span></div><div style="font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;">커요</div></div><div style="flex:0 0 40px;text-align:center;font-size:22px;color:#F5A0B1;font-weight:900;">↔</div><div style="flex:1;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:16px;height:16px;border-radius:50%;background:#FF8A3D;vertical-align:middle;"></span></div><div style="font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;">작아요</div></div></div><div style="display:flex;align-items:center;background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:9px 14px;margin-bottom:8px;"><div style="flex:1;text-align:center;"><div style="line-height:1;"><span style="font-size:15px;letter-spacing:1px;color:#3FC66B;">●●●●●●</span></div><div style="font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;">많아요</div></div><div style="flex:0 0 40px;text-align:center;font-size:22px;color:#F5A0B1;font-weight:900;">↔</div><div style="flex:1;text-align:center;"><div style="line-height:1;"><span style="font-size:15px;letter-spacing:1px;color:#3FC66B;">●●</span></div><div style="font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;">적어요</div></div></div><div style="display:flex;align-items:center;background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:9px 14px;margin-bottom:8px;"><div style="flex:1;text-align:center;"><div style="line-height:1;"><span style="font-size:20px;">🟣🟣</span></div><div style="font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;">같아요</div></div><div style="flex:0 0 40px;text-align:center;font-size:22px;color:#F5A0B1;font-weight:900;">↔</div><div style="flex:1;text-align:center;"><div style="line-height:1;"><span style="font-size:20px;">🟣🟨</span></div><div style="font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;">달라요</div></div></div><div style="text-align:center;font-size:12.5px;color:#888;margin-top:6px;">반대되는 개념을 짝지어 배워요</div></div>`);
  }
  if (card.type === "sorting") {
    return frame(`<div style="padding:6px 2px;"><div style="font-size:13px;font-weight:800;color:#D4728A;margin:0 0 2px 6px;">색깔 맞추기</div><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:36px;height:36px;border-radius:50%;background:#FF5A6E;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">빨강</div></td><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:36px;height:36px;border-radius:50%;background:#3FA0FF;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">파랑</div></td><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:36px;height:36px;border-radius:50%;background:#FFCB2E;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">노랑</div></td><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:36px;height:36px;border-radius:50%;background:#3FC66B;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">초록</div></td></tr></table><div style="font-size:13px;font-weight:800;color:#D4728A;margin:8px 0 2px 6px;">모양 맞추기</div><table style="width:100%;border-collapse:collapse;table-layout:fixed;"><tr><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:36px;height:36px;border-radius:50%;background:#FF9DBB;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">동그라미</div></td><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:34px;height:34px;border-radius:7px;background:#8AC7FF;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">네모</div></td><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="display:inline-block;width:0;height:0;border-left:19px solid transparent;border-right:19px solid transparent;border-bottom:34px solid #FFCB2E;"></span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">세모</div></td><td style="width:25%;padding:6px;text-align:center;"><div style="line-height:1;"><span style="font-size:38px;line-height:1;color:#3FC66B;">★</span></div><div style="font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;">별</div></td></tr></table><div style="text-align:center;font-size:12.5px;color:#888;margin-top:8px;">같은 색·같은 모양끼리 모아요 (분류)</div></div>`);
  }
  if (card.type === "counting") {
    return frame(`<div style="text-align:center;"><svg width="100%" viewBox="0 0 440 220" xmlns="http://www.w3.org/2000/svg"><defs><filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="2" stdDeviation="2" flood-color="#D4728A" flood-opacity="0.18"/></filter></defs><circle cx="201" cy="24" r="16" fill="#FF9DBB" filter="url(#sh)"/><text x="201" y="30" font-family="Noto Sans CJK KR" font-weight="900" font-size="17" fill="#fff" text-anchor="middle">1</text><circle cx="245" cy="24" r="10" fill="#FF5A6E"/><circle cx="186" cy="62" r="16" fill="#8AC7FF" filter="url(#sh)"/><text x="186" y="68" font-family="Noto Sans CJK KR" font-weight="900" font-size="17" fill="#fff" text-anchor="middle">2</text><circle cx="230" cy="62" r="10" fill="#3FA0FF"/><circle cx="260" cy="62" r="10" fill="#3FA0FF"/><circle cx="171" cy="100" r="16" fill="#FFD966" filter="url(#sh)"/><text x="171" y="106" font-family="Noto Sans CJK KR" font-weight="900" font-size="17" fill="#fff" text-anchor="middle">3</text><circle cx="215" cy="100" r="10" fill="#E0A800"/><circle cx="245" cy="100" r="10" fill="#E0A800"/><circle cx="275" cy="100" r="10" fill="#E0A800"/><circle cx="156" cy="138" r="16" fill="#7BE89B" filter="url(#sh)"/><text x="156" y="144" font-family="Noto Sans CJK KR" font-weight="900" font-size="17" fill="#fff" text-anchor="middle">4</text><circle cx="200" cy="138" r="10" fill="#3FC66B"/><circle cx="230" cy="138" r="10" fill="#3FC66B"/><circle cx="260" cy="138" r="10" fill="#3FC66B"/><circle cx="290" cy="138" r="10" fill="#3FC66B"/><circle cx="141" cy="176" r="16" fill="#C9AEFF" filter="url(#sh)"/><text x="141" y="182" font-family="Noto Sans CJK KR" font-weight="900" font-size="17" fill="#fff" text-anchor="middle">5</text><circle cx="185" cy="176" r="10" fill="#9B6BFF"/><circle cx="215" cy="176" r="10" fill="#9B6BFF"/><circle cx="245" cy="176" r="10" fill="#9B6BFF"/><circle cx="275" cy="176" r="10" fill="#9B6BFF"/><circle cx="305" cy="176" r="10" fill="#9B6BFF"/><text x="220" y="214" font-family="Noto Sans CJK KR" font-size="13" fill="#5A5A66" text-anchor="middle">숫자만큼 하나씩 세어요 (1·2·3·4·5)</text></svg></div>`);
  }
  if (card.type === "compare") {
    const cols = card.sides.map((s) => {
      const c = s.good ? "#7BB07B" : "#E57A8A", bg = s.good ? "#F2F9F2" : "#FDF2F4";
      return `<td style="width:50%;background:${bg};border:2px solid ${c}55;border-radius:16px;overflow:hidden;vertical-align:top;">
        <div style="background:${c};color:#fff;font-size:13px;font-weight:800;text-align:center;padding:8px 4px;">${s.good ? "&#9711; " : "&#10007; "}${esc(s.label)}</div>
        <div style="text-align:center;padding:14px 8px;"><div style="font-size:32px;line-height:1;margin-bottom:8px;">${s.emoji}</div><div style="font-size:12px;color:#5A4A4E;line-height:1.5;">${esc(s.desc)}</div></div></td>`;
    }).join(`<td style="width:10px;border:none;"></td>`);
    return frame(`<table style="border-collapse:separate;width:100%;"><tr>${cols}</tr></table>`);
  }
  if (card.type === "bigstep") {
    const cols = ["#5B8BB5", "#7BB07B", "#C99A4B"];
    const cells = card.steps.map((s, i) => {
      const c = cols[i % cols.length];
      return `<td style="border:2px solid ${c};background:#fff;border-radius:14px;overflow:hidden;text-align:center;vertical-align:top;">
        <div style="background:${c};color:#fff;font-size:12.5px;font-weight:800;padding:6px 4px;">${esc(s.head)}</div>
        <div style="padding:14px 8px;"><div style="font-size:36px;line-height:1;margin-bottom:8px;">${s.emoji}</div><div style="font-size:14px;font-weight:800;color:#3A2C30;">${esc(s.label)}</div></div></td>` +
      (i < card.steps.length - 1 ? `<td style="border:none;text-align:center;color:#D4728A;font-size:24px;width:26px;">&#9654;</td>` : "");
    }).join("");
    return frame(`<table style="border-collapse:separate;width:100%;"><tr>${cells}</tr></table>`);
  }
  if (card.type === "photoslot") {
    const showArrow = card.arrow !== false;
    const palette = [["#E8EDF7", "#9CB0DE"], ["#FBEAEE", "#E0A0B0"], ["#EAF5EC", "#9CCBA0"]];
    const photos = card.photos || [];
    const cells = card.slots.map((s, i) => {
      const [bg, bd] = palette[i % palette.length];
      const photo = photoSrc(photos[i]); // 주소를 받지 못한 사진은 빈 칸으로
      const slot = photo
        ? `<div style="width:110px;height:110px;margin:0 auto;border-radius:14px;border:2px solid ${bd};overflow:hidden;background:#fff;"><img src="${photo}" style="width:100%;height:100%;object-fit:contain;"/></div>`
        : `<div style="width:110px;height:110px;margin:0 auto;border-radius:14px;background:${bg};border:2px dashed ${bd};text-align:center;line-height:110px;font-size:26px;color:#B0A0A8;">&#128247;</div>`;
      return `<td style="text-align:center;vertical-align:top;">${slot}
        ${s ? `<div style="font-size:15px;font-weight:800;color:#3A2C30;margin-top:8px;">${esc(s)}</div>` : ""}</td>` +
      (showArrow && i < card.slots.length - 1 ? `<td style="border:none;text-align:center;color:#8A8A8A;font-size:22px;width:24px;">&#8594;</td>` : "");
    }).join("");
    return frame(`<div style="font-size:11px;color:#9A8A8F;text-align:center;margin-bottom:8px;">빈 칸에 실제 사진을 인쇄해 붙여 사용하세요.</div><table style="border-collapse:separate;width:100%;"><tr>${cells}</tr></table>`);
  }
  if (card.type === "team") {
    return frame(`<table style="width:100%;border-collapse:collapse;"><tr>
      <td style="text-align:center;width:33%;"><div style="width:60px;height:60px;border-radius:50%;background:#E8EDF7;border:3px solid #9CB0DE;text-align:center;line-height:58px;font-size:30px;margin:0 auto;">${card.left.emoji}</div><div style="font-size:14px;font-weight:800;margin-top:6px;">${esc(card.left.label)}</div>${card.left.sub ? `<div style="font-size:11px;color:#9A8A8F;">${esc(card.left.sub)}</div>` : ""}</td>
      <td style="text-align:center;width:34%;"><div style="font-size:13px;font-weight:800;color:#C4557A;margin-bottom:4px;">${esc(card.center)}</div><div style="font-size:18px;color:#D4728A;">&#9664;&#8213;&#9654;</div></td>
      <td style="text-align:center;width:33%;"><div style="width:60px;height:60px;border-radius:50%;background:#FBEAEE;border:3px solid #E0A0B0;text-align:center;line-height:58px;font-size:30px;margin:0 auto;">${card.right.emoji}</div><div style="font-size:14px;font-weight:800;margin-top:6px;">${esc(card.right.label)}</div>${card.right.sub ? `<div style="font-size:11px;color:#9A8A8F;">${esc(card.right.sub)}</div>` : ""}</td>
      </tr></table>`);
  }
  return "";
}

// ── 시각카드 라이브러리 (카탈로그) ──────────────────────────
// 편집 모드에서 여기서 골라 추가할 수 있음. 각 카드에 고유 id + category.
const CARD_LIBRARY = [
  // [의사소통 요청]
  { id: "req_help", category: "의사소통", type: "strip", title: "도움 요청 카드", items: [
    { label: "도와주세요", icon: "help" }, { label: "쉬고 싶어요", icon: "rest" } ] },
  { id: "req_want", category: "의사소통", type: "strip", title: "요청 카드", items: [
    { label: "주세요", icon: "give" }, { label: "하고 싶어요", icon: "want" } ] },
  { id: "req_attention", category: "의사소통", type: "strip", title: "관심 요청 카드", items: [
    { label: "봐 주세요", icon: "look" }, { label: "같이 해요", icon: "together" } ] },
  { id: "req_pain", category: "의사소통", type: "strip", title: "아플 때 알리는 카드", items: [
    { label: "아파요", emoji: "🤕" }, { label: "도와주세요", icon: "help" } ] },
  { id: "yesno", category: "의사소통", type: "strip", title: "네 / 아니요 카드", items: [
    { label: "네 (좋아요)", emoji: "⭕" }, { label: "아니요 (싫어요)", emoji: "❌" } ] },

  // [선택]
  { id: "choice_more", category: "선택", type: "choice", title: "선택판 (계속/그만)", options: [
    { label: "더 할래요", icon: "yes" }, { label: "그만할래요", icon: "stop" } ] },
  { id: "choice_turn", category: "선택", type: "choice", title: "차례 카드", options: [
    { label: "내 차례", icon: "me" }, { label: "기다리기", icon: "wait" } ] },
  { id: "choice_feel", category: "선택", type: "choice", title: "지금 기분", options: [
    { label: "괜찮아요", icon: "happy" }, { label: "힘들어요", icon: "sad" } ] },

  // [순서·구조]
  { id: "seq_activity", category: "순서·구조", type: "sequence", title: "활동 순서판", steps: [
    { emoji: "💺", label: "앉기" }, { emoji: "✏️", label: "" }, { emoji: "🧸", label: "쉬기" } ] },
  { id: "seq_firstthen", category: "순서·구조", type: "sequence", title: "먼저 - 그다음", steps: [
    { emoji: "📚", label: "먼저 (할 일)" }, { emoji: "🎈", label: "그다음 (좋아하는 것)" } ] },
  { id: "seq_selfreg", category: "순서·구조", type: "sequence", title: "자기조절 순서", steps: [
    { emoji: "✋", label: "멈추기" }, { emoji: "🌬️", label: "숨쉬기" }, { emoji: "🧸", label: "도구 쓰기" } ] },
  { id: "seq_nowlater", category: "순서·구조", type: "sequence", title: "지금 - 이따가", steps: [
    { emoji: "🚫", label: "지금은 안 돼요" }, { emoji: "⏰", label: "이따가 할 수 있어요" } ] },
  { id: "daily", category: "순서·구조", type: "strip", title: "오늘의 일과 (순서)", items: [
    { label: "아침 준비", emoji: "☀️" }, { label: "공부·활동", emoji: "📚" },
    { label: "밥·간식", emoji: "🍽️" }, { label: "놀이·휴식", emoji: "🤸" }, { label: "집에 가기", emoji: "🏠" } ] },

  // [감정·진정]
  { id: "emotion_scale", category: "감정·진정", type: "strip", title: "감정 온도계", items: [
    { label: "편안해요", emoji: "😌" }, { label: "조금 힘들어요", emoji: "😟" },
    { label: "많이 힘들어요", emoji: "😣" }, { label: "폭발하기 직전!", emoji: "😡" } ] },
  { id: "breathing", category: "감정·진정", type: "strip", title: "진정 심호흡 (숨쉬기 순서)", items: [
    { label: "코로 천천히 들이쉬기", emoji: "🌬️" }, { label: "잠깐 멈추기 (하나·둘·셋)", emoji: "✋" },
    { label: "입으로 후~ 내쉬기", emoji: "😮‍💨" } ] },
  { id: "calm_choice", category: "감정·진정", type: "choice", title: "진정 방법 고르기", options: [
    { label: "조용한 곳으로", emoji: "🤫" }, { label: "심호흡 하기", emoji: "🌬️" } ] },

  // [감각]
  { id: "sensory_tool", category: "감각", type: "strip", title: "감각 도구 카드", items: [
    { label: "감각 도구", icon: "fidget" }, { label: "쉼 공간 (조용한 코너)", icon: "corner" } ] },
  { id: "sensory_rest", category: "감각", type: "strip", title: "쉼 공간 카드", items: [
    { label: "쉼 공간", icon: "corner" }, { label: "쉬고 싶어요", icon: "rest" } ] },

  // [강화·보상]
  { id: "token5", category: "강화·보상", type: "token", title: "토큰판 (5개)", count: 5 },
  { id: "token3", category: "강화·보상", type: "token", title: "기다리기 토큰판 (3개)", count: 3 },
  { id: "reinforcer", category: "강화·보상", type: "strip", title: "강화제 메뉴판 (하나 고르기)", items: [
    { label: "간식", emoji: "🍬" }, { label: "좋아하는 장난감", emoji: "🧸" },
    { label: "영상 보기", emoji: "📱" }, { label: "안아주기·칭찬", emoji: "🤗" } ] },

  // [신체·통증]
  { id: "pain_where", category: "신체·통증", type: "strip", title: "어디가 아파요? (짚어보기)", items: [
    { label: "머리", emoji: "🤕" }, { label: "귀", emoji: "👂" }, { label: "이(치아)", emoji: "🦷" },
    { label: "코", emoji: "👃" }, { label: "목", emoji: "😷" }, { label: "눈", emoji: "👁️" } ] },
  { id: "pain_level", category: "신체·통증", type: "strip", title: "얼마나 아파요? (통증 정도)", items: [
    { label: "괜찮아요", emoji: "🙂" }, { label: "조금 아파요", emoji: "😟" }, { label: "많이 아파요", emoji: "😣" } ] },

  // [부모교육·안내] — 대비/관계/사진 카드
  { id: "cmp_avoid", category: "부모교육", type: "compare", title: "이렇게 도와주세요", sides: [
    { good: false, label: "매번 피하기", emoji: "🚧😰", desc: "피할수록 → 고집이 더 굳어져요" },
    { good: true, label: "조금씩 유연하게", emoji: "🧸✨", desc: "짧게 허용·대체 → 부드럽게 넘어가요" } ] },
  { id: "cmp_react", category: "부모교육", type: "compare", title: "문제행동에 반응할 때", sides: [
    { good: false, label: "바로 들어주기", emoji: "🍬😮", desc: "떼쓰면 얻어요 → 행동이 늘어요" },
    { good: true, label: "바르게 말하면 주기", emoji: "🗣️👍", desc: "적절히 요청 → 바로 반응해요" } ] },
  { id: "team_family", category: "부모교육", type: "team", title: "한 팀이 되어요", center: "같은 순서·같은 규칙",
    left: { emoji: "👵", label: "양육자 A", sub: "분명하게" }, right: { emoji: "👩", label: "양육자 B", sub: "따뜻하게" } },

  // [순서·구조] — 큰 카드/사진칸
  { id: "big_firstthen", category: "순서·구조", type: "bigstep", title: "먼저 - 그다음 (큰 카드)", steps: [
    { head: "먼저", emoji: "📚", label: "해야 할 일" }, { head: "그다음", emoji: "🛁", label: "좋아하는 것" } ] },
  { id: "photo_nowlater", category: "순서·구조", type: "photoslot", title: "지금 - 다음에 (사진 붙이기)", slots: ["지금", "다음에"] },

  // [의사소통] 추가
  { id: "emotion_express", category: "의사소통", type: "strip", title: "지금 내 기분 (감정 표현)", items: [
    { label: "기뻐요", emoji: "😄" }, { label: "슬퍼요", emoji: "😢" },
    { label: "화나요", emoji: "😠" }, { label: "무서워요", emoji: "😨" } ] },
  { id: "greeting", category: "의사소통", type: "strip", title: "인사 카드", items: [
    { label: "안녕하세요", emoji: "🙋" }, { label: "고마워요", emoji: "🙏" }, { label: "미안해요", emoji: "😌" } ] },
  { id: "toilet", category: "의사소통", type: "strip", title: "화장실 카드", items: [
    { label: "화장실 가고 싶어요", emoji: "🚽" } ] },

  // [순서·구조] 추가
  { id: "arrival", category: "순서·구조", type: "sequence", title: "등원 루틴", steps: [
    { emoji: "🎒", label: "가방 걸기" }, { emoji: "🧼", label: "손 씻기" }, { emoji: "💺", label: "자리 앉기" } ] },
  { id: "handwash", category: "순서·구조", type: "sequence", title: "손 씻기 순서", steps: [
    { emoji: "💧", label: "물 묻히기" }, { emoji: "🧼", label: "비누칠" }, { emoji: "🚿", label: "헹구기" }, { emoji: "✋", label: "닦기" } ] },
  { id: "timer", category: "순서·구조", type: "strip", title: "시각 타이머 (전이 준비)", items: [
    { label: "5분 남았어요", emoji: "⏰" }, { label: "이제 끝낼 시간", emoji: "🔔" } ] },

  // [감정·진정] 추가
  { id: "when_angry", category: "감정·진정", type: "strip", title: "화날 때 할 수 있는 것", items: [
    { label: "심호흡 하기", emoji: "🌬️" }, { label: "잠깐 자리 뜨기", icon: "corner" }, { label: "도와달라고 말하기", icon: "help" } ] },
  { id: "checkin", category: "감정·진정", type: "choice", title: "오늘 내 기분은?", options: [
    { label: "좋아요", icon: "happy" }, { label: "힘들어요", icon: "sad" } ] },

  // [행동·규칙]
  { id: "promise", category: "행동·규칙", type: "strip", title: "우리의 약속", items: [
    { label: "친구와 사이좋게", emoji: "🤝" }, { label: "차례 지키기", emoji: "🔢" }, { label: "선생님 말씀 듣기", emoji: "👂" } ] },
  { id: "quiet_slow", category: "행동·규칙", type: "strip", title: "이렇게 해요", items: [
    { label: "조용히 해요", emoji: "🤫" }, { label: "천천히 걸어요", emoji: "🚶" }, { label: "손은 무릎에", emoji: "🙌" } ] },
  { id: "welldone", category: "행동·규칙", type: "strip", title: "참 잘했어요!", items: [
    { label: "잘했어요", emoji: "👏" }, { label: "최고예요", emoji: "🌟" } ] },

  // [강화·보상] 추가
  { id: "goal_today", category: "강화·보상", type: "photoslot", title: "오늘의 목표 (사진)", slots: ["목표 활동", "보상"] },
  { id: "goal_blank", category: "강화·보상", type: "photoslot", title: "목표 - 보상 (빈칸)", slots: ["", ""] },

  // [의사소통] 추가 2차
  { id: "refuse", category: "의사소통", type: "strip", title: "싫어요 / 그만 카드", items: [
    { label: "싫어요", emoji: "🙅" }, { label: "그만할래요", icon: "stop" }, { label: "멈춰요", emoji: "✋" } ] },
  { id: "more_done", category: "의사소통", type: "choice", title: "더 / 다 했어요", options: [
    { label: "더 주세요", icon: "give" }, { label: "다 했어요", icon: "yes" } ] },
  { id: "choice3", category: "선택", type: "photoslot", title: "골라보세요 (3가지 중)", arrow: false, slots: ["", "", ""] },

  // [순서·구조] 생활자립 루틴
  { id: "brush", category: "순서·구조", type: "sequence", title: "양치 순서", steps: [
    { emoji: "🦷", label: "칫솔에 치약" }, { emoji: "😁", label: "이 닦기" }, { emoji: "💧", label: "헹구기" } ] },
  { id: "dress", category: "순서·구조", type: "sequence", title: "옷 입기 순서", steps: [
    { emoji: "👕", label: "상의" }, { emoji: "👖", label: "하의" }, { emoji: "🧦", label: "양말" }, { emoji: "👟", label: "신발" } ] },
  { id: "bedtime", category: "순서·구조", type: "strip", title: "자기 전 루틴", items: [
    { label: "씻기", emoji: "🛁" }, { label: "양치", emoji: "🦷" }, { label: "잠옷 입기", emoji: "👕" },
    { label: "책 읽기", emoji: "📖" }, { label: "잠자기", emoji: "😴" } ] },
  { id: "mealtime", category: "순서·구조", type: "sequence", title: "식사 순서", steps: [
    { emoji: "💺", label: "자리에 앉기" }, { emoji: "🍚", label: "먹기" }, { emoji: "🍽️", label: "그릇 치우기" } ] },

  // [감정·진정] 세분
  { id: "feel4", category: "감정·진정", type: "strip", title: "내 감정 알기 (4가지)", items: [
    { label: "편안해요", emoji: "😌" }, { label: "불안해요", emoji: "😰" },
    { label: "화나요", emoji: "😠" }, { label: "무서워요", emoji: "😨" } ] },
  { id: "scale5", category: "감정·진정", type: "strip", title: "감정 5점 척도", items: [
    { label: "1 - 괜찮아요", emoji: "😊" }, { label: "2 - 조금 불편", emoji: "🙂" },
    { label: "3 - 힘들어요", emoji: "😟" }, { label: "4 - 많이 힘들어요", emoji: "😣" }, { label: "5 - 폭발 직전!", emoji: "😡" } ] },

  // [행동·규칙] 추가
  { id: "hygiene", category: "행동·규칙", type: "strip", title: "위생 규칙", items: [
    { label: "손 씻어요", emoji: "🧼" }, { label: "마스크 써요", emoji: "😷" } ] },
  { id: "waiting", category: "행동·규칙", type: "strip", title: "기다려요 카드", items: [
    { label: "기다려요", emoji: "⏳" } ] },
  { id: "cleanup", category: "행동·규칙", type: "strip", title: "정리 시간", items: [
    { label: "장난감 제자리에", emoji: "🧸" }, { label: "다 정리했어요", emoji: "✨" } ] },

  // [강화·보상] 추가
  { id: "sticker", category: "강화·보상", type: "token", title: "스티커 판 (5개)", count: 5 },
  { id: "praise_type", category: "강화·보상", type: "strip", title: "칭찬 종류", items: [
    { label: "하이파이브", emoji: "🙌" }, { label: "안아주기", emoji: "🤗" }, { label: "박수", emoji: "👏" } ] },

  // [학습·활동]
  { id: "study_play_tidy", category: "학습·활동", type: "strip", title: "일과 카드 (공부·쉬기·정리)", items: [
    { label: "공부 시간", emoji: "📚" }, { label: "쉬는 시간", emoji: "🧸" }, { label: "정리 시간", emoji: "🧹" } ] },
  { id: "study_time", category: "학습·활동", type: "bigstep", title: "공부하고 놀아요", steps: [
    { head: "공부 시간", emoji: "✏️", label: "학습지 하기" }, { head: "그다음", emoji: "🎈", label: "놀이 시간" } ] },
  { id: "learn_attitude", category: "학습·활동", type: "strip", title: "학습 태도", items: [
    { label: "집중해요", emoji: "🎯" }, { label: "잘 보고 있어요", icon: "look" }, { label: "끝까지 해요", emoji: "💪" } ] },

  // [놀이·상호작용]
  { id: "play_together", category: "놀이·상호작용", type: "strip", title: "같이 놀아요", items: [
    { label: "같이 놀자", icon: "together" }, { label: "내가 할래요", icon: "me" }, { label: "너 먼저 해", emoji: "👉" } ] },
  { id: "take_turns", category: "놀이·상호작용", type: "sequence", title: "순서 바꾸기 (차례 놀이)", steps: [
    { emoji: "🙋", label: "내 차례" }, { emoji: "👉", label: "네 차례" }, { emoji: "🙋", label: "내 차례" } ] },
  { id: "win_lose", category: "놀이·상호작용", type: "choice", title: "이겼어요 / 졌어요", options: [
    { label: "이겼어요", emoji: "🎉" }, { label: "졌어요 (괜찮아)", emoji: "😌" } ] },
  { id: "play_invite", category: "놀이·상호작용", type: "strip", title: "친구에게 말 걸기", items: [
    { label: "같이 할래?", emoji: "🤝" }, { label: "이거 재밌어", emoji: "😄" }, { label: "고마워", emoji: "🙏" } ] },
  { id: "share", category: "놀이·상호작용", type: "choice", title: "나눠 쓰기", options: [
    { label: "같이 써요", emoji: "🤲" }, { label: "빌려줄게", emoji: "🎁" } ] },

  // [시간·개념]
  { id: "time_day", category: "시간·개념", type: "strip", title: "하루 시간 (아침·점심·저녁)", items: [
    { label: "아침", emoji: "🌅" }, { label: "점심", emoji: "☀️" }, { label: "저녁", emoji: "🌙" } ] },
  { id: "time_todaytom", category: "시간·개념", type: "choice", title: "오늘 / 내일", options: [
    { label: "오늘", emoji: "📅" }, { label: "내일", emoji: "➡️" } ] },
  { id: "time_beforeafter", category: "시간·개념", type: "sequence", title: "먼저 - 나중 (시간 순서)", steps: [
    { emoji: "1️⃣", label: "먼저" }, { emoji: "2️⃣", label: "나중에" } ] },
  { id: "time_beforeafter_photo", category: "시간·개념", type: "photoslot", title: "먼저 - 나중 (사진)", slots: ["먼저", "나중에"] },
  { id: "weather", category: "시간·개념", type: "strip", title: "오늘 날씨", items: [
    { label: "맑음", emoji: "☀️" }, { label: "흐림", emoji: "☁️" }, { label: "비", emoji: "🌧️" }, { label: "더워요", emoji: "🥵" }, { label: "추워요", emoji: "🥶" } ] },

  // [자기표현·자율성]
  { id: "offer_help", category: "의사소통", type: "strip", title: "도움·마음 표현 카드", items: [
    { label: "도와주세요", emoji: "🙋" }, { label: "힘들어요", emoji: "😣" }, { label: "같이 할래요", emoji: "🤝" } ] },
  { id: "my_choice", category: "의사소통", type: "choice", title: "내가 정해요", options: [
    { label: "내가 할래요", emoji: "💪" }, { label: "도와주세요", emoji: "🙋" } ] },
  { id: "how_about", category: "의사소통", type: "strip", title: "제안하기", items: [
    { label: "이거 할까요?", emoji: "💡" }, { label: "저기 갈까요?", emoji: "👉" } ] },
  // ── 커스텀 시각카드 (일반/표현언어/발달) ──────────────────
  // [표현언어 → 의사소통]
  { id: "vc_pecs", category: "의사소통", type: "pecs", title: "그림으로 부탁해요 (PECS 교환)" },
  { id: "vc_corevocab", category: "의사소통", type: "corevocab", title: "핵심 어휘 소통판" },
  { id: "vc_callcard", category: "의사소통", type: "callcard", title: "○○ 오세요 (부르기 카드·빈칸)" },
  { id: "vc_relay", category: "의사소통", type: "relay", title: "주고받기 대화 (대화 릴레이)" },
  // [표현언어 → 학습·활동]
  { id: "vc_syllable", category: "학습·활동", type: "syllable", title: "또박또박 말해요 (음절 도트·빈칸)" },
  { id: "vc_slidewindow", category: "학습·활동", type: "slidewindow", title: "한 글자씩 창문 (슬라이드·빈칸)" },
  { id: "vc_sentence", category: "학습·활동", type: "sentence", title: "문장 늘리기 (한 마디→여러 마디)" },

  // [발달 → 학습·활동]
  { id: "vc_receptive", category: "학습·활동", type: "receptive", title: "이렇게 해요 (지시 따르기)" },
  { id: "vc_bodyparts", category: "학습·활동", type: "bodyparts", title: "어디 있나요? (신체 부위)" },
  { id: "vc_opposite", category: "학습·활동", type: "opposite", title: "반대 개념 (크다·많다·같다)" },
  { id: "vc_sorting", category: "학습·활동", type: "sorting", title: "같은 것끼리 (색깔·모양 분류)" },
  { id: "vc_counting", category: "학습·활동", type: "counting", title: "숫자 세기 (1~5)" },
  // [발달 → 놀이·상호작용]
  { id: "vc_jointattn", category: "놀이·상호작용", type: "jointattn", title: "저기 봐! (함께 보기·공동주의)" },
  { id: "vc_eyecontact", category: "놀이·상호작용", type: "eyecontact", title: "나 봐! (눈맞춤)" },
  { id: "vc_imitate", category: "놀이·상호작용", type: "imitate", title: "나처럼 해봐 (동작 모방)" },
  { id: "vc_bodysignal", category: "신체·통증", type: "bodysignal", title: "내 몸이 말해요 (몸 신호)" },

  // [일반 → 시간·개념]
  { id: "vc_countdown", category: "시간·개념", type: "countdown", title: "이제 곧 바꿔요 (5-4-3-2-1)" },
  { id: "vc_progressbar", category: "시간·개념", type: "progressbar", title: "얼마나 남았을까? (진행 막대)" },
  // [일반 → 감정·진정]
  { id: "vc_traffic", category: "감정·진정", type: "traffic", title: "멈춰-생각-행동 (신호등)" },
  { id: "vc_volcano", category: "감정·진정", type: "volcano", title: "내 마음 화산 (지금 몇 층?)" },
  { id: "vc_pinwheel", category: "감정·진정", type: "pinwheel", title: "후~ 불어요! (호흡 연습)" },
  { id: "vc_voicemeter", category: "감정·진정", type: "voicemeter", title: "내 목소리 크기 (0~4단계)" },
  // [일반 → 놀이·상호작용]
  { id: "vc_distance", category: "놀이·상호작용", type: "distance", title: "딱 좋은 거리 (친구와 간격)" },
  { id: "vc_turntable", category: "놀이·상호작용", type: "turntable", title: "누구 차례일까? (차례 표시판)" },
];
const CARD_CATEGORIES = ["의사소통", "선택", "순서·구조", "감정·진정", "감각", "강화·보상", "신체·통증", "부모교육", "행동·규칙", "학습·활동", "놀이·상호작용", "시간·개념"];

// opts: { secs: 2차 기능들, teen: 중·고등학생, school: 학교(PBS) 문서 }
// 2026-12-06 원장 승인: 2차 기능 카드도 넣고, 본문 카드 이름과 맞추고, 부모님용에는 카드마다 쓰는 법(use) 한 줄을 붙인다.
// 청소년·학교 문서에서는 유아용 카드(그림 교환·안아주기 등)를 나이에 맞게 바꾼다.
function getVisualCards(func, opts = {}) {
  const teen = !!opts.teen, school = !!opts.school, pain = !!opts.pain || func === "physical";
  const secs = (opts.secs || []).filter((f) => f !== func);
  const escOn = func === "escape" || secs.includes("escape");
  const reinforcerMenu = { type: "strip", title: "강화제 메뉴판 (하나 고르기)", items: teen ? [
    { label: "간식", emoji: "🍬" },
    { label: "자유 시간", emoji: "⏰" },
    { label: "영상 보기", emoji: "📱" },
    { label: "칭찬·하이파이브", emoji: "🙌" },
  ] : [
    { label: "간식", emoji: "🍬" },
    { label: "좋아하는 장난감", emoji: "🧸" },
    { label: "영상 보기", emoji: "📱" },
    school ? { label: "칭찬·하이파이브", emoji: "🙌" } : { label: "안아주기·칭찬", emoji: "🤗" },
  ], use: "별을 다 모았거나 정한 만큼 마쳤을 때 이 판에서 하나를 고르게 하시면 됩니다. 문제행동 직후에는 꺼내지 않으시는 편이 좋습니다." };
  const tokenUse = "미리 정한 바른 행동(예: 카드로 요청하기, 정한 만큼 하기)을 할 때마다 별을 하나씩 채워 주시고, 다 모으면 미리 정한 좋아하는 것을 주시면 됩니다.";
  const helpCard = { type: "strip", title: "도움 요청 카드 (도와주세요·쉬고 싶어요)", items: [
    { label: "도와주세요", icon: "help" },
    { label: "쉬고 싶어요", icon: "rest" },
  ], use: teen ? "할 일을 시작할 때 가까이 두게 하시고, '쉬고 싶어요'를 말이나 카드로 알리면 잠깐 쉬게 하고 '도와주세요'를 알리면 바로 도와주시면 됩니다." : "할 일을 시작할 때 아이 앞에 놓아 두시고, '쉬고 싶어요'를 짚으면 잠깐 쉬게 하고 '도와주세요'를 짚으면 바로 도와주시면 됩니다.",
    ...(school ? { useX: "'쉬고 싶어요'는 처음에는 요청할 때마다 받고 자리 잡으면 정해 둔 횟수·시간 안에서 받으며, 도전적 행동 직후에는 받지 않음. '도와주세요'에는 바로 도움을 줌." } : {}) }; // 휴식 패스를 이 카드로 합침 (2026-12-09)
  const attnCard = { type: "strip", title: "관심 요청 카드", items: [
    { label: "봐 주세요", icon: "look" },
    { label: "같이 해요", icon: "together" },
  ], use: (teen ? "관심이 필요할 때 말이나 이 카드로 알리게 하시고, 그렇게 알리면" : "아이가 관심이 필요해 보일 때 이 카드를 짚거나 건네도록 도와주시고, 카드를 쓰면") + " 부모님이 하시던 일을 멈추고 바로 눈을 맞춰 반응하시면 됩니다." };
  const waitCard = { type: "strip", title: "기다리는 중 카드", items: [{ label: "기다리는 중", icon: "wait" }],
    use: (teen ? "'잠깐 이야기할 수 있어요?'처럼 말로 요청하는 것이 익숙해진 뒤에 쓰시면 됩니다." : "'봐 주세요'가 익숙해진 뒤에 쓰시면 됩니다.") + " 바로 반응하기 어려울 때 \"잠깐만\" 하며 이 카드를 " + (teen ? "보여 주시고" : "아이 손에 쥐여 주시고") + ", 조용히 기다리면 짧은 시간 안에 약속대로 반응하시면 됩니다." };
  const wantCard = { type: "strip", title: "요청 카드", items: [
    { label: "주세요", icon: "give" },
    { label: "하고 싶어요", icon: "want" },
  ], use: (teen ? "원하는 것을 말이나 이 카드로 요청하게 하시고, 그렇게 요청하면 바로" : "원하는 것이 보일 때 이 카드를 짚거나 건네도록 도와주시고, 카드를 쓰면 바로") + " 주시면 됩니다. 익숙해지면 \"이따가 줄게\"라고 말하고 조금씩 기다리게 하시면 됩니다."
    + (escOn ? " 다만 해야 할 일을 하던 중에 요청하면 정한 만큼 마친 뒤에 주시면 됩니다." : "") };
  const nowLater = { type: "sequence", title: "지금-다음 카드", steps: ["지금은 안 돼요", "이따가"],
    use: "지금 할 수 없을 때 두 칸을 함께 짚어 언제 할 수 있는지 보여 주시고, 약속한 때가 되면 꼭 지켜 주시면 됩니다." };
  const restIn = func !== "sensory"; // 감각 기능 아이에게는 쉼 공간을 두지 않음 (원장 결정 2026-12-09)
  const toolCard = { type: "strip", title: "감각 도구 카드", items: [
    { label: "감각 도구", icon: "fidget" },
    ...(restIn ? [{ label: "쉼 공간 (조용한 코너)", icon: "corner" }] : []),
  ], use: "도구에 익숙해진 뒤 " + (teen ? "감각 도구가 필요하다고 말이나 정해 둔 신호로 알리면" : "아이가 '감각 도구'를 짚으면") + " 바로 건네시면 됩니다."
    + (escOn ? " 할 일을 하던 중이라면 손에 쥐고 쓸 수 있는 도구를 건네시거나, 정한 만큼 마친 뒤에 쓰게 하시면 됩니다." : "")
    + (!restIn ? "" : pain ? " '쉼 공간'은 아이가 쉬고 싶다고" + (teen ? "(말이나 몸짓으로)" : "(말이나 몸짓, 카드로)") + " 알리거나 아파 보일 때 쓰시되, 아파 보이지 않으면 이 행동 바로 뒤에는 보내지 않는 편이 좋고, 쉬는 동안에는 곁에서 지켜보시면 됩니다."
      : " '쉼 공간'은 아이가 쉬고 싶다고" + (teen ? "(말이나 몸짓으로)" : "(말이나 몸짓, 카드로)") + " 알렸을 때만 쓰시되 이 행동 바로 뒤에는 보내지 않는 편이 좋고, 쉬는 동안에는 곁에서 지켜보시면 됩니다."),
    useX: !restIn ? "도구에 익숙해진 뒤에는 요청할 때 건넴." : pain ? "'쉼 공간'은 쉬고 싶다고 알렸거나 통증이 의심될 때 쓰며, 통증 의심 없이 도전적 행동 직후에는 쓰지 않고, 쉬는 동안 시야에서 놓치지 않음."
      : "'쉼 공간'은 쉬고 싶다고" + (teen ? "(말이나 몸짓으로)" : "(말이나 몸짓, 카드로)") + " 알렸을 때만 쓰고, 도전적 행동 직후에는 쓰지 않으며, 쉬는 동안 시야에서 놓치지 않음." };
  const selfReg = { type: "sequence", title: "자기조절 순서", steps: [
    { emoji: "✋", label: "멈추기" }, { emoji: "🌬️", label: "숨쉬기" }, { emoji: "🧸", label: "도구 쓰기" },
  ], use: "차분할 때 순서를 함께 연습해 두시고, 행동이 나오려 할 때 카드를 짚어 '멈추기 → 숨쉬기 → 도구 쓰기' 순서로 이끄시면 됩니다." };
  const painCard = { type: "strip", title: "아플 때 알리는 카드", items: [
    { label: "아파요", emoji: "🤕" },
    { label: "도와주세요", icon: "help" },
    ...(school ? [{ label: "보건실 가고 싶어요", emoji: "🏥" }] : []),
  ], use: teen ? "아플 때 말이나 이 카드로 알리게 하시고, 그렇게 알리면 바로 살펴봐 주시면 됩니다." : "아이 손이 닿는 곳에 두시고, 아이가 '아파요'를 짚으면 바로 살펴봐 주시면 됩니다." };
  const painLevel = { type: "strip", title: "얼마나 아파요? (통증 정도)", items: [
    { label: "괜찮아요", emoji: "🙂" },
    { label: "조금 아파요", emoji: "😟" },
    { label: "많이 아파요", emoji: "😣" },
  ], use: (teen ? "말로 설명하기 어려울 때 이 카드로" : "'아파요'를 알렸을 때") + " 얼마나 아픈지 고르게 하시고, '많이 아파요'를 고르거나 같은 곳을 자꾸 짚으면 병원 진료를 받아 보시는 편이 좋습니다." };
  const pecsCard = { type: "pecs", title: "그림으로 부탁해요 (PECS 교환)",
    use: "좋아하는 것의 그림이나 사진을 작은 카드로 만들어 두시고, 아이가 그 카드를 어른 손에 건네면 바로 그것을 주시면 됩니다."
      + (escOn ? " 다만 해야 할 일을 하던 중에 건네면 정한 만큼 마친 뒤에 주시면 됩니다." : "") };
  const waitToken = { type: "token", title: "기다리기 토큰판", count: 3, use: "기다려야 할 때 아이 앞에 두고 조금씩 기다릴 때마다 별을 하나씩 채워 주시고, 다 채우면 원하는 것을 주시면 됩니다." };
  const turnCard = { type: "turntable", title: "누구 차례일까? (차례 표시판)", use: "형제자매나 친구와 번갈아 쓸 때 누구 차례인지 짚어 보여 주시고, 차례를 기다리면 칭찬하시면 됩니다." };
  const firstThen = (use) => ({ ...CARD_LIBRARY.find((c) => c.id === "seq_firstthen"), use });
  const countdown = (use) => ({ type: "countdown", title: "이제 곧 바꿔요 (5-4-3-2-1)", use });

  const sets = {
    // 회피 기능: 도움·휴식 요청, 먼저-그다음, 남은 양, 순서, 전환 예고, 선택만 기본으로 (원장 승인 2026-11-15)
    escape: [
      helpCard,
      ...(false ? [{ type: "strip", title: "휴식 패스", items: [{ label: "휴식 패스 (잠깐 쉬기)", icon: "rest" }],
        use: "학교에서 정해 둔 조건에서만 쓰는 카드라, 집에서는 쓰지 않으셔도 됩니다(집에서는 '쉬고 싶어요' 카드를 쓰시면 됩니다).",
        useX: "'쉬고 싶어요' 카드로 요청하면 쉬게 하되, 처음에는 요청할 때마다 받고 자리 잡으면 정해 둔 횟수·시간 안에서 씀. 도전적 행동 직후에는 받지 않음." }] : []),
      firstThen("할 일을 시작하기 전에 '먼저' 칸에 할 일, '그다음' 칸에 좋아하는 것을 정해 보여 주시고, 할 일을 마치면 약속한 것을 주시면 됩니다."),
      { type: "progressbar", title: "얼마나 남았을까? (진행 막대)", ...(teen || school ? { done: "다 채우면 끝!" } : {}),
        use: "하나 끝낼 때마다 한 칸씩 함께 칠하시면, 얼마나 남았는지 아이가 볼 수 있습니다." },
      { type: "sequence", title: "활동 순서판", steps: ["앉기", "정한 만큼 하기", "쉬기"],
        use: "할 일을 시작하기 전에 순서를 함께 짚어 보시고, 한 단계가 끝날 때마다 다시 짚어 주시면 됩니다." },
      countdown("활동을 바꾸기 전에 숫자를 하나씩 짚으며 알려 주시고, 1이 되면 다음 활동으로 넘어가시면 됩니다."),
      // 2026-12-06 원장 승인: '그만할래요'가 과제를 끝내는 카드가 되지 않게
      { type: "choice", title: "선택판", options: [
        { label: "더 할래요", emoji: "👍" },
        { label: "조금 쉬고 할래요", emoji: "😌" }, // 두 칸 그림 크기를 같게 (2026-12-09)
      ], use: "정한 만큼을 마쳤을 때만 보여 주시고, '더 할래요'를 고르면 이어서 하고 '조금 쉬고 할래요'를 고르면 짧게 쉰 뒤 다시 하시면 됩니다. 할 일 중간에 쉬고 싶어 하면 '쉬고 싶어요' 카드를 쓰게 하시면 됩니다.",
        useX: "정해진 분량을 마친 시점에만 제시함. 과제 중 휴식 요청은 '쉬고 싶어요' 카드로 받음." },
    ],
    // 관심 끌기: 관심 요청·부르기·기다리기·강화만 기본으로 (원장 승인 2026-11-15)
    attention: [
      attnCard,
      { type: "callcard", title: "○○ 오세요 (부르기 카드·빈칸)", use: "아이가 이 카드로 부르면 바로 다가가 반응하시면 됩니다." },
      waitCard,
    ], // 관심 기능에는 물건 강화(메뉴판·토큰판)를 넣지 않음 (2026-12-09)
    // 선호물 획득: 요청·기다리기·전환 예고·차례·강화 (핵심 어휘 소통판은 요청 카드와 겹쳐 뺌, 원장 승인 2026-11-15)
    tangible: [
      wantCard,
      ...(teen ? [] : [pecsCard]),
      nowLater,
      waitToken,
      countdown("좋아하는 것을 끝내야 하기 전에 숫자를 하나씩 짚으며 알려 주시고, 1이 되면 정리하시면 됩니다."),
      ...(teen ? [] : [turnCard]),
      reinforcerMenu,
    ],
    // 감각 기능: 감각 도구 요청·자기조절·일정·기다리기·강화 (감정·목소리 카드는 편집에서 추가)
    sensory: [
      toolCard,
      firstThen("할 일을 시작하기 전에 '먼저' 칸에 할 일, '그다음' 칸에 좋아하는 감각 활동을 정해 보여 주시고, 마치면 약속대로 하게 하시면 됩니다."),
      { type: "token", title: "토큰판", count: 5, use: tokenUse },
    ],
    // 신체 불편·통증: 아픔 알리기·위치·정도·몸 신호·쉼 공간 (신체 부위 이름·심호흡은 편집에서 추가, 원장 승인 2026-11-15)
    physical: [
      painCard,
      { type: "strip", title: "어디가 아파요? (짚어보기)", items: [
        { label: "머리", emoji: "🧑" },
        { label: "배", emoji: "🤢" },
        { label: "귀", emoji: "👂" },
        { label: "이(치아)", emoji: "🦷" },
      ], use: "'아파요'를 알렸을 때 함께 꺼내 아픈 곳을 짚게 하시면 됩니다." },
      painLevel,
      ...(teen ? [] : [{ type: "bodysignal", title: "내 몸이 말해요 (몸 신호)", use: "배고파요·목말라요·피곤해요·더워요를 아이가 짚어 알리면 먹을 것이나 물을 주시거나, 쉬게 하시거나, 시원하게 해 주시는 등 바로 도와주시면 됩니다." }]),
      { type: "strip", title: "쉼 공간 (조용한 코너)", items: [
        { label: "쉼 공간", icon: "corner" },
        { label: "쉬고 싶어요", icon: "rest" },
      ], use: "아이가 '쉬고 싶어요'를 알리거나 아파 보일 때 조용한 곳에서 쉬게 하시되, 아파 보이지 않으면 이 행동 바로 뒤에는 보내지 않는 편이 좋고, 쉬는 동안에는 곁에서 지켜보시면 됩니다.",
        useX: "'쉬고 싶어요'를 알렸거나 통증이 의심될 때 쓰며, 통증 의심 없이 도전적 행동 직후에는 쓰지 않고, 쉬는 동안 시야에서 놓치지 않음." },
    ],
  };
  // 2차 기능: 본문이 말하는 요청 카드를 함께 넣는다 (1차 카드 뒤에, 이름이 같으면 한 번만)
  const SEC = {
    escape: [helpCard, firstThen("할 일을 시작하기 전에 '먼저' 칸에 할 일, '그다음' 칸에 원하는 것을 정해 보여 주시고, 할 일을 마치면 약속한 것을 주시면 됩니다.")],
    attention: [attnCard, waitCard],
    // 본문 2차 줄에 나오는 카드: 학교는 차례 표시판·기다리기 토큰판, 센터 유아는 그림 교환
    tangible: [wantCard, nowLater, ...(school ? [...(teen ? [] : [turnCard]), waitToken] : teen ? [] : [pecsCard])],
    sensory: teen ? [toolCard] : [toolCard, selfReg],
    physical: [painCard, painLevel],
  };
  let list = [...(sets[func] || sets.escape)];
  secs.forEach((f) => (SEC[f] || []).forEach((cd) => { if (!list.some((x) => x.title === cd.title)) list.push(cd); }));
  // 중·고등학생에게는 유아용 카드(토큰판·강화제 메뉴·요청 손그림·지금-다음·순서판·진행 막대·숫자 세기)를 빼고 사용 시각 약속 카드를 쓴다 (원장 결정 2026-12-08)
  if (teen) {
    const KID_ONLY = new Set([reinforcerMenu.title, "토큰판", waitToken.title, wantCard.title, nowLater.title, "활동 순서판", "얼마나 남았을까? (진행 막대)", "이제 곧 바꿔요 (5-4-3-2-1)"]);
    const hadWant = [func, ...secs].includes("tangible");
    list = list.filter((x) => !KID_ONLY.has(x.title));
    if (hadWant) list.push({ type: "sequence", title: opts.foodOnly ? "간식 시각 약속 카드" : "사용 시각 약속 카드", steps: ["지금 할 일", opts.foodOnly ? "○시 ○분에 먹기" : "○시 ○분부터 사용"],
      use: opts.foodOnly ? "간식을 지금 줄 수 없을 때 몇 시에 먹을 수 있는지 적어 보여 주시고, 그 시간이 되면 약속대로 주시면 됩니다." : "원하는 것을 지금 쓸 수 없을 때 몇 시부터 쓸 수 있는지 적어 보여 주시고, 그 시간이 되면 약속대로 주시면 됩니다.",
      useX: opts.foodOnly ? "지금 줄 수 없는 것(예: 간식)은 먹을 수 있는 시각을 적어 미리 보여 주고, 시각이 되면 약속대로 제공함." : "지금 쓸 수 없는 물건(예: 휴대폰)은 반환·사용 시각을 적어 미리 보여 주고, 시각이 되면 약속대로 제공함." });
  }
  // 주로 말로 하는 아이에게는 그림카드 교환 카드를 넣지 않는다 (원장 승인 2026-12-09)
  if (opts.commMode === "말") list = list.filter((x) => x.type !== "pecs");
  if (opts.teen && opts.parent) list = list.map((x) => x.use ? { ...x, use: teenChild(x.use) } : x);
  if (opts.commMode) list = list.map((x) => x.use ? { ...x, use: commFit(x.use, { teen: !!opts.teen, commMode: opts.commMode }) } : x);
  // 본문에 쓰임이 나오는 카드만 남긴다 (원장 결정 2026-12-09). 최소 2장은 남김
  if (opts.bodyText) {
    const B = String(opts.bodyText);
    const KEY = [[/도움 요청/, /도와주세요|쉬고 싶어요|도움|휴식/], [/먼저 ?- ?그다음/, /먼저 ?- ?그다음|'먼저'.{0,12}'그다음'|먼저 이거, 그다음/], [/진행 막대/, /남은|진행/], [/활동 순서판/, /순서판|순서표|일정/],
      [/곧 바꿔요/, /곧 바꿔|숫자를 하나씩|5-4-3|전환 예고|전이.{0,10}예고|끝내야 하기 전에 예고|끝내야 할 때는 미리 예고/], [/^선택판/, /선택판|더 할래요/], [/관심 요청/, /봐 주세요|관심을 요청|관심 요청|같이 해요/], [/부르기 카드/, /부르/], [/기다리는 중/, /기다리는 중|잠깐만/],
      [/토큰판/, /토큰|별을|별 /], [/메뉴판|고르기 판/, /메뉴|고르게|하나를 고/], [/^요청 카드/, /주세요|요청/], [/그림으로 부탁해요/, /그림 교환|PECS|그림 카드|사진 카드/],
      [/지금-다음/, /이따가|지금은 안/], [/누구 차례/, /차례/], [/감각 도구/, /도구/], [/자기조절/, /자기조절|진정|멈추기/], [/아플 때/, /아파|통증|아프/],
      [/어디가 아파요/, /아픈 곳|어디가 아픈|부위/], [/얼마나 아파요/, /얼마나 아픈|아픈 정도|통증 정도|얼굴 그림/], [/몸 신호/, /몸 신호|배고|목말|피곤/], [/^쉼 공간/, /쉼 공간|쉬는 곳|조용한 곳/], [/사용 시각 약속/, /시각/]];
    const keep = list.filter((x) => { const k = KEY.find(([t]) => t.test(x.title)); return !k || k[1].test(B); });
    list = keep.length ? keep : list.slice(0, 1);
  }
  // 도움 요청 카드가 있으면 아플 때 카드의 '도와주세요'는 겹치므로 뺀다
  if (list.some((x) => /^도움 요청 카드/.test(x.title))) list = list.map((x) => /^아플 때 알리는 카드/.test(x.title) ? { ...x, items: x.items.filter((it) => it.label !== "도와주세요") } : x);
  list = list.map((x) => /^아플 때 알리는 카드/.test(x.title) && x.items.some((it) => it.label === "도와주세요") && !/도와주세요/.test(x.use || "") ? { ...x, use: x.use.replace(/주시면 됩니다\.$/, "주시고, ") + "'도와주세요'를 짚으면 바로 도와주시면 됩니다." } : x);
  // 카드 설명도 '문제행동' 대신 '이 행동' (2026-12-09)
  list = list.map((x) => ({ ...x, ...(x.use ? { use: x.use.replace(/문제행동/g, "이 행동") } : {}) }));
  // 부모님용: 학교에서만 쓰는 카드·말은 빼고 쉬운 이름으로 (2026-12-08)
  if (opts.parent) list = list.filter((x) => x.title !== "휴식 패스").map((x) => x.title === reinforcerMenu.title ? { ...x, title: "좋아하는 것 고르기 판" }
    : x.type === "pecs" ? { ...x, title: "그림으로 부탁해요 (그림 카드 교환)" }
    : /^아플 때 알리는 카드/.test(x.title) && school ? { ...x, items: x.items.filter((it) => it.label !== "보건실 가고 싶어요") } : x);
  return list;
}

function CardFrame({ title, children, accent = "#D4728A", accentBg = "#FFF0F3" }) {
  return (
    <div style={{ background: "#fff", border: `2px solid ${accent}33`, borderRadius: 16, overflow: "hidden", boxShadow: "0 2px 10px rgba(212,114,138,0.08)", marginBottom: 4 }}>
      <div style={{ background: accent, color: "#fff", fontSize: 13.5, fontWeight: 800, padding: "9px 14px", letterSpacing: "0.2px" }}>{title}</div>
      <div style={{ padding: 14, background: accentBg }}>{children}</div>
    </div>
  );
}

// ── 시각카드용 컬러 픽토그램 아이콘 (화면용, 워드 대신 PDF에서 렌더) ──
function CardIcon(props) {
  return emojify(CardIconRaw(props));
}
function CardIconRaw({ name, size = 34 }) {
  // 이모지로 표현하는 아이콘 (표정·사람 동작·명확한 사물)
  const emojiMap = {
    help: "🙋", rest: "😌", look: "👀", together: "🤝", me: "🙋",
    wait: "⏳", give: "🤲", want: "❤️", corner: "🏠", happy: "😊", sad: "😢",
  };
  if (emojiMap[name]) {
    return <span style={{ fontSize: size * 1.15, lineHeight: 1, display: "inline-block" }}>{emojiMap[name]}</span>;
  }
  // SVG로 유지하는 아이콘 (브랜드 톤·ABA 상징성 중요: yes/stop/fidget)
  const svg = { width: size, height: size, viewBox: "0 0 48 48", xmlns: "http://www.w3.org/2000/svg" };
  const icons = {
    // 예/더하기 — 체크 동그라미(초록)
    yes: <><circle cx="24" cy="24" r="16" fill="#DCF0E1" stroke="#5C9A72" strokeWidth="2.4" /><path d="M16 24l5 5 11-11" fill="none" stroke="#5C9A72" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></>,
    // 그만 — 팔각형(빨강, 고퀄)
    stop: <><path d="M17 5h14l12 12v14L31 43H17L5 31V17z" fill="#E84D7F"/><ellipse cx="18" cy="13" rx="5" ry="2.6" fill="#fff" opacity="0.28"/><path d="M18 18l12 12M30 18L18 30" stroke="#fff" strokeWidth="3.2" strokeLinecap="round"/></>,
    // 감각 도구 — 별모양 감각공
    fidget: <><circle cx="24" cy="24" r="13" fill="#D9C9F0" stroke="#8A6FB0" strokeWidth="2" /><g fill="#B79AE0"><circle cx="24" cy="9" r="3.5" /><circle cx="24" cy="39" r="3.5" /><circle cx="9" cy="24" r="3.5" /><circle cx="39" cy="24" r="3.5" /><circle cx="13" cy="13" r="3" /><circle cx="35" cy="13" r="3" /><circle cx="13" cy="35" r="3" /><circle cx="35" cy="35" r="3" /></g><circle cx="24" cy="24" r="5" fill="#fff" opacity="0.6" /></>,
  };
  return <svg {...svg}>{icons[name] || icons.yes}</svg>;
}

function VisualCard(props) {
  // 카드 아래 '쓰는 법' 한 줄: 부모님용은 card.use, 전문가용은 card.useX (원장 승인 2026-12-06)
  const note = props.note === "parent" ? props.card.use : props.note === "expert" ? props.card.useX : null;
  if (!note) return emojify(VisualCardRaw(props));
  return (
    <div>
      {emojify(VisualCardRaw(props))}
      <div style={{ fontSize: 12.5, color: "#6B5A5F", lineHeight: 1.6, margin: "2px 4px 10px", padding: "6px 10px", background: "#FFF8F0", borderRadius: 8 }}>▸ {note}</div>
    </div>
  );
}
function VisualCardRaw({ card, slotEditable, onSlotPhoto }) {
  if (card.type === "sequence") {
    const stepColors = ["#5B8BB5", "#7BB07B", "#C99A4B", "#9B7BB5"];
    const vertical = card.steps.length >= 4; // 4단계 이상은 세로 배치
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", alignItems: "center", gap: vertical ? 4 : 6, justifyContent: "center" }}>
          {card.steps.map((st, i) => {
            const col = stepColors[i % stepColors.length];
            const label = typeof st === "string" ? st : st.label;
            const emoji = typeof st === "string" ? null : st.emoji;
            return (
              <React.Fragment key={i}>
                <div style={{ flex: vertical ? "none" : "1 1 0", width: vertical ? "100%" : "auto", minWidth: vertical ? "auto" : 64, background: "#fff", border: `2px solid ${col}`, borderRadius: 12, overflow: "hidden", textAlign: "center" }}>
                  <div style={{ background: col, color: "#fff", fontSize: 10.5, fontWeight: 700, padding: "3px 0" }}>{i + 1}단계</div>
                  <div style={{ padding: vertical ? "10px 6px" : "12px 6px" }}>
                    {emoji && <div style={{ fontSize: 26, lineHeight: 1, marginBottom: 5 }}>{emoji}</div>}
                    <div style={{ fontSize: 13.5, fontWeight: 800, color: "#3A2C30" }}>{label}</div>
                  </div>
                </div>
                {i < card.steps.length - 1 && <span style={{ fontSize: 20, color: "#D4728A", flexShrink: 0 }}>{vertical ? "\u2193" : "\u2192"}</span>}
              </React.Fragment>
            );
          })}
        </div>
      </CardFrame>
    );
  }
  if (card.type === "strip") {
    const n = card.items.length;
    const cols = n === 1 ? 1 : n === 2 ? 2 : n === 4 ? 2 : 3; // 4개는 2x2, 나머지 최대 3열
    const big = n === 1; // 1개짜리는 크게
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, 1fr)`, gap: 10 }}>
          {card.items.map((it, i) => {
            const label = typeof it === "string" ? it : it.label;
            const icon = typeof it === "string" ? null : it.icon;
            const emoji = typeof it === "string" ? null : it.emoji;
            return (
              <div key={i} style={{ background: "#fff", border: "2px solid #F5A0B1", borderRadius: 14, padding: big ? "36px 8px" : "16px 8px", textAlign: "center", boxShadow: "0 1px 4px rgba(212,114,138,0.06)" }}>
                <div style={{ marginBottom: big ? 14 : 8, display: "flex", justifyContent: "center", alignItems: "center", minHeight: big ? 70 : 42 }}>
                  {emoji ? <span style={{ fontSize: big ? 68 : 40, lineHeight: 1 }}>{emoji}</span> : icon ? <CardIcon name={icon} size={big ? 68 : 40} /> : <span style={{ color: "#D4728A", fontWeight: 800, fontSize: 24 }}>{i + 1}</span>}
                </div>
                <div style={{ fontSize: big ? 20 : 14.5, fontWeight: 800, color: "#3A2C30", lineHeight: 1.35 }}>{label}</div>
              </div>
            );
          })}
        </div>
      </CardFrame>
    );
  }
  if (card.type === "choice") {
    const cols = [["#5B8BB5", "#EEF3FB"], ["#C99A4B", "#FBF6EC"]];
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "flex", gap: 12 }}>
          {card.options.map((op, i) => {
            const label = typeof op === "string" ? op : op.label;
            const icon = typeof op === "string" ? null : op.icon;
            const emoji = typeof op === "string" ? null : op.emoji;
            const [col, bg] = cols[i % 2];
            return (
              <div key={i} style={{ flex: 1, borderRadius: 16, overflow: "hidden", border: `2px solid ${col}55`, background: bg }}>
                <div style={{ background: col, color: "#fff", fontSize: 13, fontWeight: 800, textAlign: "center", padding: "7px 4px" }}>{label}</div>
                <div style={{ padding: "16px 8px", textAlign: "center", minHeight: 40 }}>
                  {emoji ? <span style={{ fontSize: 38, lineHeight: 1 }}>{emoji}</span>
                    : icon ? <div style={{ display: "flex", justifyContent: "center" }}><CardIcon name={icon} size={40} /></div> : null}
                </div>
              </div>
            );
          })}
        </div>
      </CardFrame>
    );
  }
  if (card.type === "token") {
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "center", marginBottom: 10 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {Array.from({ length: card.count }).map((_, i) => (
              <div key={i} style={{ width: 44, height: 44, borderRadius: 12, border: "2px dashed #E89AAC", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, color: "#F0C0CC" }}>{"\u2605"}</div>
            ))}
          </div>
          <span style={{ fontSize: 22, color: "#D4728A" }}>{"\u2192"}</span>
          <div style={{ width: 52, height: 52, borderRadius: 12, background: "#FFF0F3", border: "2px solid #F5A0B1", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 26 }}>🎁</div>
        </div>
        <div style={{ textAlign: "center", fontSize: 12, fontWeight: 700, color: "#C4557A" }}>{card.count}개 모으면 좋아하는 활동!</div>
      </CardFrame>
    );
  }
  if (card.type === "voicemeter") {
    return (
      <CardFrame title={card.title}>
        <div>
          <div style={{ display:"flex", alignItems:"center", gap:12, background:"#fff", border:"2px solid #2ED4C4", borderRadius:14, padding:"8px 12px", marginBottom:6 }}>
            <div style={{ width:40, height:40, borderRadius:"50%", background:"#2ED4C4", color:"#fff", fontWeight:900, fontSize:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>0</div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:2, height:34, flexShrink:0 }}><div style={{ width:5, height:6, borderRadius:1.5, background:"#2ED4C4" }} /><div style={{ width:5, height:11, borderRadius:1.5, background:"#ECE2E8" }} /><div style={{ width:5, height:16, borderRadius:1.5, background:"#ECE2E8" }} /><div style={{ width:5, height:21, borderRadius:1.5, background:"#ECE2E8" }} /><div style={{ width:5, height:26, borderRadius:1.5, background:"#ECE2E8" }} /></div>
            <div style={{ marginLeft:4 }}>
              <div style={{ fontSize:17, fontWeight:800, color:"#D4728A" }}>조용히</div>
              <div style={{ fontSize:12.5, color:"#888" }}>소리 안 내기</div>
            </div>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:12, background:"#fff", border:"2px solid #3FA0FF", borderRadius:14, padding:"8px 12px", marginBottom:6 }}>
            <div style={{ width:40, height:40, borderRadius:"50%", background:"#3FA0FF", color:"#fff", fontWeight:900, fontSize:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>1</div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:2, height:34, flexShrink:0 }}><div style={{ width:5, height:6, borderRadius:1.5, background:"#3FA0FF" }} /><div style={{ width:5, height:11, borderRadius:1.5, background:"#3FA0FF" }} /><div style={{ width:5, height:16, borderRadius:1.5, background:"#ECE2E8" }} /><div style={{ width:5, height:21, borderRadius:1.5, background:"#ECE2E8" }} /><div style={{ width:5, height:26, borderRadius:1.5, background:"#ECE2E8" }} /></div>
            <div style={{ marginLeft:4 }}>
              <div style={{ fontSize:17, fontWeight:800, color:"#D4728A" }}>속삭임</div>
              <div style={{ fontSize:12.5, color:"#888" }}>비밀 얘기</div>
            </div>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:12, background:"#fff", border:"2px solid #3FC66B", borderRadius:14, padding:"8px 12px", marginBottom:6 }}>
            <div style={{ width:40, height:40, borderRadius:"50%", background:"#3FC66B", color:"#fff", fontWeight:900, fontSize:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>2</div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:2, height:34, flexShrink:0 }}><div style={{ width:5, height:6, borderRadius:1.5, background:"#3FC66B" }} /><div style={{ width:5, height:11, borderRadius:1.5, background:"#3FC66B" }} /><div style={{ width:5, height:16, borderRadius:1.5, background:"#3FC66B" }} /><div style={{ width:5, height:21, borderRadius:1.5, background:"#ECE2E8" }} /><div style={{ width:5, height:26, borderRadius:1.5, background:"#ECE2E8" }} /></div>
            <div style={{ marginLeft:4 }}>
              <div style={{ fontSize:17, fontWeight:800, color:"#D4728A" }}>작은 소리</div>
              <div style={{ fontSize:12.5, color:"#888" }}>짝꿍이랑</div>
            </div>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:12, background:"#fff", border:"2px solid #FFCB2E", borderRadius:14, padding:"8px 12px", marginBottom:6 }}>
            <div style={{ width:40, height:40, borderRadius:"50%", background:"#FFCB2E", color:"#fff", fontWeight:900, fontSize:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>3</div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:2, height:34, flexShrink:0 }}><div style={{ width:5, height:6, borderRadius:1.5, background:"#FFCB2E" }} /><div style={{ width:5, height:11, borderRadius:1.5, background:"#FFCB2E" }} /><div style={{ width:5, height:16, borderRadius:1.5, background:"#FFCB2E" }} /><div style={{ width:5, height:21, borderRadius:1.5, background:"#FFCB2E" }} /><div style={{ width:5, height:26, borderRadius:1.5, background:"#ECE2E8" }} /></div>
            <div style={{ marginLeft:4 }}>
              <div style={{ fontSize:17, fontWeight:800, color:"#D4728A" }}>보통 소리</div>
              <div style={{ fontSize:12.5, color:"#888" }}>수업 발표</div>
            </div>
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:12, background:"#fff", border:"2px solid #FF5A6E", borderRadius:14, padding:"8px 12px", marginBottom:6 }}>
            <div style={{ width:40, height:40, borderRadius:"50%", background:"#FF5A6E", color:"#fff", fontWeight:900, fontSize:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>4</div>
            <div style={{ display:"flex", alignItems:"flex-end", gap:2, height:34, flexShrink:0 }}><div style={{ width:5, height:6, borderRadius:1.5, background:"#FF5A6E" }} /><div style={{ width:5, height:11, borderRadius:1.5, background:"#FF5A6E" }} /><div style={{ width:5, height:16, borderRadius:1.5, background:"#FF5A6E" }} /><div style={{ width:5, height:21, borderRadius:1.5, background:"#FF5A6E" }} /><div style={{ width:5, height:26, borderRadius:1.5, background:"#FF5A6E" }} /></div>
            <div style={{ marginLeft:4 }}>
              <div style={{ fontSize:17, fontWeight:800, color:"#D4728A" }}>큰 소리</div>
              <div style={{ fontSize:12.5, color:"#888" }}>운동장에서</div>
            </div>
          </div>
        </div>
      </CardFrame>
    );
  }
  if (card.type === "countdown") {
    return (
      <CardFrame title={card.title}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:4 }}>
          <div style={{ width:40, height:40, borderRadius:"50%", background:"#3FC66B", color:"#fff", fontWeight:900, fontSize:19, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>5</div>
          <span style={{ color:"#F5A0B1", fontSize:18, fontWeight:900 }}>&#8250;</span>
          <div style={{ width:44, height:44, borderRadius:"50%", background:"#2ED4C4", color:"#fff", fontWeight:900, fontSize:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>4</div>
          <span style={{ color:"#F5A0B1", fontSize:18, fontWeight:900 }}>&#8250;</span>
          <div style={{ width:48, height:48, borderRadius:"50%", background:"#3FA0FF", color:"#fff", fontWeight:900, fontSize:22, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>3</div>
          <span style={{ color:"#F5A0B1", fontSize:18, fontWeight:900 }}>&#8250;</span>
          <div style={{ width:52, height:52, borderRadius:"50%", background:"#FF8A3D", color:"#fff", fontWeight:900, fontSize:24, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>2</div>
          <span style={{ color:"#F5A0B1", fontSize:18, fontWeight:900 }}>&#8250;</span>
          <div style={{ width:56, height:56, borderRadius:"50%", background:"#FF5A6E", color:"#fff", fontWeight:900, fontSize:26, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>1</div>
        </div>
        <div style={{ textAlign:"center", marginTop:14 }}>
          <span style={{ display:"inline-block", background:"#F5A0B1", color:"#fff", fontWeight:800, fontSize:16, padding:"9px 22px", borderRadius:14 }}>다음 활동!</span>
        </div>
      </CardFrame>
    );
  }
  if (card.type === "traffic") {
    return (
      <CardFrame title={card.title}>
        <div style={{ display:"flex", alignItems:"center", gap:16 }}>
          <div style={{ background:"#3A3A46", borderRadius:22, padding:"6px 0", width:76, flexShrink:0 }}>
            <div style={{ width:56, height:56, borderRadius:"50%", background:"#FF5A6E", color:"#fff", fontWeight:900, fontSize:15, display:"flex", alignItems:"center", justifyContent:"center", margin:"8px auto" }}>멈춰</div>
            <div style={{ width:56, height:56, borderRadius:"50%", background:"#FFCB2E", color:"#fff", fontWeight:900, fontSize:15, display:"flex", alignItems:"center", justifyContent:"center", margin:"8px auto" }}>생각</div>
            <div style={{ width:56, height:56, borderRadius:"50%", background:"#3FC66B", color:"#fff", fontWeight:900, fontSize:15, display:"flex", alignItems:"center", justifyContent:"center", margin:"8px auto" }}>행동</div>
          </div>
          <div>
            <div style={{ marginBottom:16 }}>
              <div style={{ fontSize:19, fontWeight:900, color:"#D4728A" }}>멈춰</div>
              <div style={{ fontSize:14, color:"#5A5A66" }}>잠깐 멈춰요</div>
            </div>
            <div style={{ marginBottom:16 }}>
              <div style={{ fontSize:19, fontWeight:900, color:"#D4728A" }}>생각</div>
              <div style={{ fontSize:14, color:"#5A5A66" }}>어떻게 할까?</div>
            </div>
            <div style={{ marginBottom:16 }}>
              <div style={{ fontSize:19, fontWeight:900, color:"#D4728A" }}>행동</div>
              <div style={{ fontSize:14, color:"#5A5A66" }}>좋은 선택!</div>
            </div>
          </div>
        </div>
      </CardFrame>
    );
  }
  if (card.type === "progressbar") {
    return (
      <CardFrame title={card.title}>
        <div style={{ display:"flex" }}>
            <div style={{ flex:1, height:52, border:"2px dashed #F5A0B1", borderLeft:"2px dashed #F5A0B1", display:"flex", alignItems:"center", justifyContent:"center", fontSize:26, fontWeight:900, color:"#F0DDE6" }}>1</div>
            <div style={{ flex:1, height:52, border:"2px dashed #F5A0B1", borderLeft:"none", display:"flex", alignItems:"center", justifyContent:"center", fontSize:26, fontWeight:900, color:"#F0DDE6" }}>2</div>
            <div style={{ flex:1, height:52, border:"2px dashed #F5A0B1", borderLeft:"none", display:"flex", alignItems:"center", justifyContent:"center", fontSize:26, fontWeight:900, color:"#F0DDE6" }}>3</div>
            <div style={{ flex:1, height:52, border:"2px dashed #F5A0B1", borderLeft:"none", display:"flex", alignItems:"center", justifyContent:"center", fontSize:26, fontWeight:900, color:"#F0DDE6" }}>4</div>
            <div style={{ flex:1, height:52, border:"2px dashed #F5A0B1", borderLeft:"none", display:"flex", alignItems:"center", justifyContent:"center", fontSize:26, fontWeight:900, color:"#F0DDE6" }}>5</div>
        </div>
        <div style={{ fontSize:13, color:"#5A5A66", marginTop:8 }}>&#8594; 하나 끝낼 때마다 칸을 색칠하거나 스티커로 채워요</div>
        <div style={{ textAlign:"center", fontSize:17, fontWeight:900, color:"#3FC66B", marginTop:6 }}>{card.done || "다 채우면 끝! 참 잘했어요"}</div>
      </CardFrame>
    );
  }
  if (card.type === "volcano") {
    return (
      <CardFrame title={card.title}>
        <div style={{ display:"flex", alignItems:"center", gap:14 }}>
          <div style={{ flexShrink:0 }} dangerouslySetInnerHTML={{ __html: "<svg width=\"150\" height=\"168\" viewBox=\"0 0 150 178\" xmlns=\"http://www.w3.org/2000/svg\"><defs><linearGradient id=\"sky\" x1=\"0\" y1=\"0\" x2=\"0\" y2=\"1\"><stop offset=\"0\" stop-color=\"#FFF6F8\"/><stop offset=\"1\" stop-color=\"#FFF0F3\"/></linearGradient><filter id=\"soft\" x=\"-30%\" y=\"-30%\" width=\"160%\" height=\"160%\"><feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"2.5\" flood-color=\"#A88A64\" flood-opacity=\"0.25\"/></filter></defs><ellipse cx=\"75\" cy=\"158\" rx=\"66\" ry=\"9\" fill=\"#E8D5C0\" opacity=\"0.5\"/><path d=\"M18 156 L54 58 Q62 44 75 44 Q88 44 96 58 L132 156 Z\" fill=\"#CBB392\" stroke=\"#A88A64\" stroke-width=\"2\" filter=\"url(#soft)\"/><path d=\"M54 58 Q62 46 75 46 Q88 46 96 58 L90 70 Q82 62 75 62 Q68 62 60 70 Z\" fill=\"#B89B76\" opacity=\"0.5\"/><path d=\"M22 156 L40 122 L110 122 L128 156 Z\" fill=\"#4CAF63\"/><path d=\"M40 122 L54 92 L96 92 L110 122 Z\" fill=\"#FFCB2E\"/><path d=\"M54 92 L64 66 L86 66 L96 92 Z\" fill=\"#FF8A3D\"/><path d=\"M64 66 L71 50 L79 50 L86 66 Z\" fill=\"#FF5A6E\"/><path d=\"M22 156 L40 122 L110 122 L128 156 Z\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1\" opacity=\"0.35\"/><path d=\"M40 122 L54 92 L96 92 L110 122 Z\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1\" opacity=\"0.35\"/><path d=\"M54 92 L64 66 L86 66 L96 92 Z\" fill=\"none\" stroke=\"#fff\" stroke-width=\"1\" opacity=\"0.35\"/><ellipse cx=\"75\" cy=\"50\" rx=\"15\" ry=\"4.5\" fill=\"#C0392B\"/><path d=\"M62 50 q6 -14 6 -22 M75 49 q0 -18 0 -30 M88 50 q-6 -14 -6 -24\" stroke=\"#FF5A6E\" stroke-width=\"4.5\" fill=\"none\" stroke-linecap=\"round\"/><circle cx=\"68\" cy=\"24\" r=\"4\" fill=\"#FF7A4D\"/><circle cx=\"75\" cy=\"16\" r=\"5\" fill=\"#FF5A6E\"/><circle cx=\"83\" cy=\"22\" r=\"4.2\" fill=\"#FF7A4D\"/><circle cx=\"71\" cy=\"12\" r=\"3\" fill=\"#FFCB2E\"/><circle cx=\"80\" cy=\"10\" r=\"3.2\" fill=\"#FFCB2E\"/><circle cx=\"75\" cy=\"7\" r=\"2.4\" fill=\"#FFE066\"/><circle cx=\"64\" cy=\"30\" r=\"2.2\" fill=\"#FFCB2E\"/><circle cx=\"86\" cy=\"28\" r=\"2.4\" fill=\"#FFCB2E\"/></svg>" }} />
          <div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
              <span style={{ width:18, height:18, borderRadius:5, background:"#FF5A6E", display:"inline-block" }} />
              <span style={{ fontSize:15, fontWeight:800, color:"#3A2C30" }}>4. 폭발!</span>
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
              <span style={{ width:18, height:18, borderRadius:5, background:"#FF8A3D", display:"inline-block" }} />
              <span style={{ fontSize:15, fontWeight:800, color:"#3A2C30" }}>3. 화가 나요</span>
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
              <span style={{ width:18, height:18, borderRadius:5, background:"#FFCB2E", display:"inline-block" }} />
              <span style={{ fontSize:15, fontWeight:800, color:"#3A2C30" }}>2. 조금 답답해요</span>
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10 }}>
              <span style={{ width:18, height:18, borderRadius:5, background:"#4CAF63", display:"inline-block" }} />
              <span style={{ fontSize:15, fontWeight:800, color:"#3A2C30" }}>1. 괜찮아요</span>
            </div>
          </div>
        </div>
      </CardFrame>
    );
  }
  if (card.type === "pinwheel") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:8px 4px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:34%;text-align:center;vertical-align:middle;\"><div style=\"font-size:52px;line-height:1;\">🌬️</div><div style=\"font-size:12px;color:#888;font-weight:700;margin-top:2px;\">후~ 불어요</div></td><td style=\"width:30%;text-align:center;vertical-align:middle;\"><svg width=\"92\" height=\"110\" viewBox=\"0 0 92 118\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M46 52 L74 24 A40 40 0 0 1 74 80 Z\" fill=\"#FF9DBB\" stroke=\"#fff\" stroke-width=\"2.5\"/><path d=\"M46 52 L74 80 A40 40 0 0 1 18 80 Z\" fill=\"#8AC7FF\" stroke=\"#fff\" stroke-width=\"2.5\"/><path d=\"M46 52 L18 80 A40 40 0 0 1 18 24 Z\" fill=\"#FFD966\" stroke=\"#fff\" stroke-width=\"2.5\"/><path d=\"M46 52 L18 24 A40 40 0 0 1 74 24 Z\" fill=\"#7BE89B\" stroke=\"#fff\" stroke-width=\"2.5\"/><circle cx=\"46\" cy=\"52\" r=\"8\" fill=\"#9B6BFF\" stroke=\"#fff\" stroke-width=\"2.5\"/><rect x=\"43\" y=\"92\" width=\"6\" height=\"24\" rx=\"3\" fill=\"#B0784A\"/></svg></td><td style=\"width:36%;vertical-align:middle;\"><div style=\"font-size:12.5px;font-weight:800;color:#D4728A;margin-bottom:5px;\">숨 길이</div><div style=\"display:flex;gap:3px;align-items:flex-end;\"><div style=\"width:16%;height:14px;background:#FFD9E4;border-radius:3px;\"></div><div style=\"width:16%;height:20px;background:#FFC2D5;border-radius:3px;\"></div><div style=\"width:16%;height:26px;background:#FF9DBB;border-radius:3px;\"></div><div style=\"width:16%;height:32px;background:#F5A0B1;border-radius:3px;\"></div><div style=\"width:16%;height:38px;background:#E8829A;border-radius:3px;\"></div></div><div style=\"display:flex;justify-content:space-between;font-size:10px;color:#999;margin-top:3px;\"><span>짧게</span><span>아주 길게!</span></div></td></tr></table><div style=\"text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:10px;\">길게 불수록 바람개비가 오래 돌아요</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "distance") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:6px 2px;\"><div style=\"display:flex;align-items:center;background:#fff;border:2.5px solid #FF5A6E;border-radius:14px;padding:8px 14px;margin-bottom:7px;\"><div style=\"flex:1;font-size:28px;line-height:1;letter-spacing:-6px;\">🧒👦</div><div style=\"text-align:right;\"><div style=\"font-size:15px;font-weight:800;color:#3A2C30;\">너무 가까워요</div><div style=\"font-size:11px;color:#888;\">뒤로 한 걸음</div></div></div><div style=\"display:flex;align-items:center;background:#fff;border:2.5px solid #3FC66B;border-radius:14px;padding:8px 14px;margin-bottom:7px;\"><div style=\"flex:1;font-size:28px;line-height:1;letter-spacing:10px;\">🧒👦</div><div style=\"text-align:right;\"><div style=\"font-size:15px;font-weight:800;color:#3A2C30;\">딱 좋아요</div><div style=\"font-size:11px;color:#888;\">이 정도!</div></div></div><div style=\"display:flex;align-items:center;background:#fff;border:2.5px solid #3FA0FF;border-radius:14px;padding:8px 14px;margin-bottom:7px;\"><div style=\"flex:1;font-size:28px;line-height:1;letter-spacing:46px;\">🧒👦</div><div style=\"text-align:right;\"><div style=\"font-size:15px;font-weight:800;color:#3A2C30;\">너무 멀어요</div><div style=\"font-size:11px;color:#888;\">조금 가까이</div></div></div><div style=\"text-align:center;font-size:12.5px;color:#888;margin-top:6px;\">친구와 알맞은 거리를 지켜요</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "turntable") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:8px 2px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"text-align:center;vertical-align:top;width:25%;\"><div style=\"font-size:20px;color:#9B6BFF;line-height:1;margin-bottom:2px;\">▼</div><div style=\"display:inline-block;font-size:40px;line-height:1;border-radius:50%;box-shadow:0 0 0 3px #9B6BFF;\">🧒</div><div style=\"width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;\"></div><div style=\"font-size:11px;font-weight:800;color:#9B6BFF;margin-top:2px;\">지금 차례!</div></td><td style=\"text-align:center;vertical-align:top;width:25%;\"><div style=\"height:22px;\"></div><div style=\"display:inline-block;font-size:40px;line-height:1;border-radius:50%;\">👧</div><div style=\"width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;\"></div><div style=\"height:15px;\"></div></td><td style=\"text-align:center;vertical-align:top;width:25%;\"><div style=\"height:22px;\"></div><div style=\"display:inline-block;font-size:40px;line-height:1;border-radius:50%;\">👦</div><div style=\"width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;\"></div><div style=\"height:15px;\"></div></td><td style=\"text-align:center;vertical-align:top;width:25%;\"><div style=\"height:22px;\"></div><div style=\"display:inline-block;font-size:40px;line-height:1;border-radius:50%;\">🧒</div><div style=\"width:72%;height:20px;margin:4px auto 0;border-bottom:1.5px solid #8A7A80;\"></div><div style=\"height:15px;\"></div></td></tr></table><div style=\"text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:8px;\">화살표가 가리키는 사람이 차례예요</div><div style=\"text-align:center;font-size:11px;color:#8A7A80;margin-top:2px;\">빈칸에 이름 쓰기</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "syllable") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"text-align:center;\"><svg width=\"100%\" viewBox=\"0 0 440 116\" xmlns=\"http://www.w3.org/2000/svg\"><defs><filter id=\"sh\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\"><feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"2\" flood-color=\"#D4728A\" flood-opacity=\"0.18\"/></filter></defs><circle cx=\"56\" cy=\"34\" r=\"24\" fill=\"#FF9DBB\" filter=\"url(#sh)\"/><ellipse cx=\"48\" cy=\"27\" rx=\"8\" ry=\"5\" fill=\"#fff\" opacity=\"0.4\"/><circle cx=\"56\" cy=\"34\" r=\"14\" fill=\"#fff\" opacity=\"0.55\"/><circle cx=\"97\" cy=\"34\" r=\"3.5\" fill=\"#F5A0B1\"/><circle cx=\"138\" cy=\"34\" r=\"24\" fill=\"#8AC7FF\" filter=\"url(#sh)\"/><ellipse cx=\"130\" cy=\"27\" rx=\"8\" ry=\"5\" fill=\"#fff\" opacity=\"0.4\"/><circle cx=\"138\" cy=\"34\" r=\"14\" fill=\"#fff\" opacity=\"0.55\"/><circle cx=\"179\" cy=\"34\" r=\"3.5\" fill=\"#F5A0B1\"/><circle cx=\"220\" cy=\"34\" r=\"24\" fill=\"#FFD966\" filter=\"url(#sh)\"/><ellipse cx=\"212\" cy=\"27\" rx=\"8\" ry=\"5\" fill=\"#fff\" opacity=\"0.4\"/><circle cx=\"220\" cy=\"34\" r=\"14\" fill=\"#fff\" opacity=\"0.55\"/><circle cx=\"261\" cy=\"34\" r=\"3.5\" fill=\"#F5A0B1\"/><circle cx=\"302\" cy=\"34\" r=\"24\" fill=\"#7BE89B\" filter=\"url(#sh)\"/><ellipse cx=\"294\" cy=\"27\" rx=\"8\" ry=\"5\" fill=\"#fff\" opacity=\"0.4\"/><circle cx=\"302\" cy=\"34\" r=\"14\" fill=\"#fff\" opacity=\"0.55\"/><circle cx=\"343\" cy=\"34\" r=\"3.5\" fill=\"#F5A0B1\"/><circle cx=\"384\" cy=\"34\" r=\"24\" fill=\"#C9AEFF\" filter=\"url(#sh)\"/><ellipse cx=\"376\" cy=\"27\" rx=\"8\" ry=\"5\" fill=\"#fff\" opacity=\"0.4\"/><circle cx=\"384\" cy=\"34\" r=\"14\" fill=\"#fff\" opacity=\"0.55\"/><text x=\"220\" y=\"80\" font-family=\"Noto Sans CJK KR\" font-weight=\"800\" font-size=\"14\" fill=\"#D4728A\" text-anchor=\"middle\">빈 동그라미에 목표 단어를 한 글자씩 써넣으세요</text><text x=\"220\" y=\"104\" font-family=\"Noto Sans CJK KR\" font-size=\"13\" fill=\"#888\" text-anchor=\"middle\">하나씩 짚으며 또박또박 · 음절 추가 방지</text></svg></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "slidewindow") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<svg width=\"100%\" viewBox=\"0 0 440 330\" xmlns=\"http://www.w3.org/2000/svg\"><defs><filter id=\"sh\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\"><feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"3\" flood-color=\"#D4728A\" flood-opacity=\"0.18\"/></filter></defs><g font-family=\"Noto Sans CJK KR\"> <!-- 예시1: 2음절 --> <text x=\"18\" y=\"46\" font-weight=\"800\" font-size=\"14\" fill=\"#D4728A\">2음절</text> <rect x=\"96\" y=\"20\" width=\"326\" height=\"44\" rx=\"12\" fill=\"#FFF0F3\" stroke=\"#F5A0B1\" stroke-width=\"2\"/> <circle cx=\"128\" cy=\"42\" r=\"14\" fill=\"#7BC47F\"/><circle cx=\"170\" cy=\"42\" r=\"14\" fill=\"#E8829A\"/> <rect x=\"196\" y=\"22\" width=\"224\" height=\"40\" rx=\"10\" fill=\"#F5A0B1\" opacity=\"0.92\"/> <rect x=\"196\" y=\"22\" width=\"224\" height=\"40\" rx=\"10\" fill=\"none\" stroke=\"#E07A93\" stroke-width=\"1.5\" opacity=\"0.5\"/> <path d=\"M210 34 l-8 8 8 8 M204 42 h20\" stroke=\"#fff\" stroke-width=\"2.5\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/> <text x=\"320\" y=\"47\" font-weight=\"700\" font-size=\"12\" fill=\"#fff\" text-anchor=\"middle\">덮개로 가림</text> <!-- 예시2: 4음절 --> <text x=\"18\" y=\"118\" font-weight=\"800\" font-size=\"14\" fill=\"#D4728A\">4음절</text> <rect x=\"96\" y=\"92\" width=\"326\" height=\"44\" rx=\"12\" fill=\"#FFF0F3\" stroke=\"#F5A0B1\" stroke-width=\"2\"/> <circle cx=\"128\" cy=\"114\" r=\"14\" fill=\"#7BC47F\"/><circle cx=\"170\" cy=\"114\" r=\"14\" fill=\"#E8829A\"/><circle cx=\"212\" cy=\"114\" r=\"14\" fill=\"#C96A82\"/><circle cx=\"254\" cy=\"114\" r=\"14\" fill=\"#E8829A\"/> <rect x=\"280\" y=\"94\" width=\"140\" height=\"40\" rx=\"10\" fill=\"#F5A0B1\" opacity=\"0.92\"/> <rect x=\"280\" y=\"94\" width=\"140\" height=\"40\" rx=\"10\" fill=\"none\" stroke=\"#E07A93\" stroke-width=\"1.5\" opacity=\"0.5\"/> <path d=\"M294 106 l-8 8 8 8 M288 114 h20\" stroke=\"#fff\" stroke-width=\"2.5\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/> <!-- 예시3: 6음절 (덮개 없음) --> <text x=\"18\" y=\"190\" font-weight=\"800\" font-size=\"14\" fill=\"#D4728A\">6음절</text> <rect x=\"96\" y=\"164\" width=\"326\" height=\"44\" rx=\"12\" fill=\"#FFF0F3\" stroke=\"#F5A0B1\" stroke-width=\"2\"/> <circle cx=\"128\" cy=\"186\" r=\"14\" fill=\"#7BC47F\"/><circle cx=\"170\" cy=\"186\" r=\"14\" fill=\"#E8829A\"/><circle cx=\"212\" cy=\"186\" r=\"14\" fill=\"#C96A82\"/><circle cx=\"254\" cy=\"186\" r=\"14\" fill=\"#E8829A\"/><circle cx=\"296\" cy=\"186\" r=\"14\" fill=\"#C96A82\"/><circle cx=\"338\" cy=\"186\" r=\"14\" fill=\"#D9506E\"/> <text x=\"220\" y=\"224\" font-size=\"13\" fill=\"#5A5A66\" text-anchor=\"middle\">덮개를 좌우로 밀어 필요한 음절 수만큼만 보여요</text> <!-- 오려 쓰는 덮개 --> <text x=\"18\" y=\"258\" font-weight=\"800\" font-size=\"13\" fill=\"#888\">✂ 오려 쓰는 덮개</text> <rect x=\"18\" y=\"266\" width=\"404\" height=\"52\" rx=\"10\" fill=\"#F5A0B1\" stroke=\"#D4728A\" stroke-width=\"1.5\" stroke-dasharray=\"6 4\"/> <!-- 왼쪽: 창문(오려낼 구멍) --> <rect x=\"30\" y=\"276\" width=\"150\" height=\"32\" rx=\"7\" fill=\"#fff\" stroke=\"#E07A93\" stroke-width=\"1.5\" stroke-dasharray=\"5 3\"/> <text x=\"105\" y=\"296\" font-weight=\"700\" font-size=\"11.5\" fill=\"#D4728A\" text-anchor=\"middle\">창문 (여기 오려내기)</text> <!-- 오른쪽: 가리는 분홍부분 --> <text x=\"300\" y=\"288\" font-weight=\"700\" font-size=\"11.5\" fill=\"#fff\" text-anchor=\"middle\">이쪽이 동그라미를</text> <text x=\"300\" y=\"304\" font-weight=\"700\" font-size=\"11.5\" fill=\"#fff\" text-anchor=\"middle\">가려줍니다</text> </g></svg>" }} />
      </CardFrame>
    );
  }
  if (card.type === "pecs") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:8px 4px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"text-align:center;vertical-align:middle;width:19%;\"><div style=\"font-size:44px;line-height:1;\">🧒</div><div style=\"font-size:13px;font-weight:800;color:#D4728A;margin-top:4px;\">아이</div></td><td style=\"text-align:center;vertical-align:middle;width:20%;\"><div style=\"display:inline-block;background:#fff;border:2.5px solid #F5A0B1;border-radius:9px;padding:7px 6px;box-shadow:0 2px 6px rgba(212,114,138,0.18);\"><div style=\"font-size:26px;line-height:1;\">🍪</div></div><div style=\"font-size:11px;font-weight:700;color:#888;margin-top:4px;\">그림카드</div></td><td style=\"text-align:center;vertical-align:middle;width:22%;\"><div style=\"font-size:12px;font-weight:800;color:#3FC66B;margin-bottom:2px;\">건네요</div><div style=\"font-size:30px;color:#3FC66B;line-height:1;font-weight:900;\">→</div></td><td style=\"text-align:center;vertical-align:middle;width:19%;\"><div style=\"font-size:44px;line-height:1;\">👩‍🏫</div><div style=\"font-size:13px;font-weight:800;color:#D4728A;margin-top:4px;\">어른</div></td><td style=\"text-align:center;vertical-align:middle;width:20%;\"><div style=\"font-size:40px;line-height:1;\">🍪</div><div style=\"font-size:11px;font-weight:700;color:#E0A800;margin-top:4px;\">간식</div></td></tr></table><div style=\"text-align:center;font-size:14px;font-weight:800;color:#D4728A;margin-top:12px;\">그림카드를 건네면 원하는 것을 받아요</div><div style=\"text-align:center;font-size:12px;color:#888;margin-top:4px;\">그림카드로 요청하기 (PECS 1단계)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "callcard") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:10px 4px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"text-align:center;vertical-align:middle;width:26%;\"><div style=\"font-size:48px;line-height:1;\">🙋</div></td><td style=\"text-align:center;vertical-align:middle;width:16%;\"><div style=\"font-size:30px;color:#3FC66B;font-weight:900;line-height:1;\">→</div></td><td style=\"text-align:center;vertical-align:middle;width:58%;\"><div style=\"display:inline-flex;align-items:center;gap:8px;background:#fff;border:2.5px solid #F5A0B1;border-radius:16px;padding:10px 16px;box-shadow:0 2px 8px rgba(212,114,138,0.18);\"><span style=\"min-width:52px;border-bottom:3px dashed #F5A0B1;font-size:20px;font-weight:900;color:#D4728A;text-align:center;padding-bottom:2px;\">○○</span><span style=\"font-size:22px;font-weight:900;color:#3FC66B;\">오세요!</span></div></td></tr></table><div style=\"text-align:center;font-size:13.5px;font-weight:800;color:#D4728A;margin-top:12px;\">○○ 칸에 부를 사람 이름 쓰기</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "corevocab") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:6px 2px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">➕</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">더</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">🙏</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">주세요</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">✋</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">그만</div></div></td></tr><tr><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">🙋</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">도와줘</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">⭕</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">네</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">❌</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">아니요</div></div></td></tr></table><div style=\"text-align:center;font-size:12.5px;color:#888;margin-top:8px;\">자주 쓰는 핵심 어휘를 손가락으로 짚어 말해요</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "sentence") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"text-align:center;\"><svg width=\"100%\" viewBox=\"0 0 440 160\" xmlns=\"http://www.w3.org/2000/svg\"><defs><filter id=\"sh\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\"><feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"2\" flood-color=\"#D4728A\" flood-opacity=\"0.18\"/></filter></defs><rect x=\"30\" y=\"6\" width=\"48\" height=\"32\" rx=\"9\" fill=\"#D4728A\"/><text x=\"54\" y=\"28\" font-family=\"Noto Sans CJK KR\" font-weight=\"800\" font-size=\"12.5\" fill=\"#fff\" text-anchor=\"middle\">1어절</text><rect x=\"88\" y=\"7\" width=\"64\" height=\"34\" rx=\"10\" fill=\"#fff\" stroke=\"#FF9DBB\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\" filter=\"url(#sh)\"/><text x=\"120\" y=\"31\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F0DDE6\" text-anchor=\"middle\">___</text><rect x=\"30\" y=\"50\" width=\"48\" height=\"32\" rx=\"9\" fill=\"#D4728A\"/><text x=\"54\" y=\"72\" font-family=\"Noto Sans CJK KR\" font-weight=\"800\" font-size=\"12.5\" fill=\"#fff\" text-anchor=\"middle\">2어절</text><rect x=\"88\" y=\"51\" width=\"64\" height=\"34\" rx=\"10\" fill=\"#fff\" stroke=\"#FF9DBB\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\" filter=\"url(#sh)\"/><text x=\"120\" y=\"75\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F0DDE6\" text-anchor=\"middle\">___</text><text x=\"167\" y=\"75\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F5A0B1\" text-anchor=\"middle\">+</text><rect x=\"180\" y=\"51\" width=\"64\" height=\"34\" rx=\"10\" fill=\"#fff\" stroke=\"#8AC7FF\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\" filter=\"url(#sh)\"/><text x=\"212\" y=\"75\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F0DDE6\" text-anchor=\"middle\">___</text><rect x=\"30\" y=\"94\" width=\"48\" height=\"32\" rx=\"9\" fill=\"#D4728A\"/><text x=\"54\" y=\"116\" font-family=\"Noto Sans CJK KR\" font-weight=\"800\" font-size=\"12.5\" fill=\"#fff\" text-anchor=\"middle\">3어절</text><rect x=\"88\" y=\"95\" width=\"64\" height=\"34\" rx=\"10\" fill=\"#fff\" stroke=\"#FF9DBB\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\" filter=\"url(#sh)\"/><text x=\"120\" y=\"119\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F0DDE6\" text-anchor=\"middle\">___</text><text x=\"167\" y=\"119\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F5A0B1\" text-anchor=\"middle\">+</text><rect x=\"180\" y=\"95\" width=\"64\" height=\"34\" rx=\"10\" fill=\"#fff\" stroke=\"#8AC7FF\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\" filter=\"url(#sh)\"/><text x=\"212\" y=\"119\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F0DDE6\" text-anchor=\"middle\">___</text><text x=\"259\" y=\"119\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F5A0B1\" text-anchor=\"middle\">+</text><rect x=\"272\" y=\"95\" width=\"64\" height=\"34\" rx=\"10\" fill=\"#fff\" stroke=\"#FFD966\" stroke-width=\"2.5\" stroke-dasharray=\"6 4\" filter=\"url(#sh)\"/><text x=\"304\" y=\"119\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"15\" fill=\"#F0DDE6\" text-anchor=\"middle\">___</text><text x=\"220\" y=\"152\" font-family=\"Noto Sans CJK KR\" font-size=\"11.5\" fill=\"#5A5A66\" text-anchor=\"middle\">빈 칸에 단어를 채워 점점 길게 (예: 공 → 공 주세요 → 빨간 공 주세요)</text></svg></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "relay") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:8px 4px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:8px;\"><tr><td style=\"width:16%;text-align:center;vertical-align:middle;\"><div style=\"font-size:36px;line-height:1;\">🧒</div><div style=\"font-size:10px;color:#D4728A;font-weight:700;\">나</div></td><td style=\"width:60%;vertical-align:middle;\"><div style=\"background:#FF9DBB;color:#fff;border-radius:16px;border-bottom-left-radius:4px;padding:12px 40px;font-size:14px;font-weight:700;display:inline-block;\"></div></td><td style=\"width:24%;\"></td></tr></table><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:8px;\"><tr><td style=\"width:24%;\"></td><td style=\"width:60%;vertical-align:middle;text-align:right;\"><div style=\"background:#8AC7FF;color:#fff;border-radius:16px;border-bottom-right-radius:4px;padding:12px 40px;font-size:14px;font-weight:700;display:inline-block;\"></div></td><td style=\"width:16%;text-align:center;vertical-align:middle;\"><div style=\"font-size:36px;line-height:1;\">👦</div><div style=\"font-size:10px;color:#5B8BB5;font-weight:700;\">친구</div></td></tr></table><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:16%;text-align:center;vertical-align:middle;\"><div style=\"font-size:36px;line-height:1;\">🧒</div></td><td style=\"width:60%;vertical-align:middle;\"><div style=\"background:#FF9DBB;color:#fff;border-radius:16px;border-bottom-left-radius:4px;padding:12px 40px;font-size:14px;font-weight:700;display:inline-block;\"></div></td><td style=\"width:24%;\"></td></tr></table><div style=\"text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:12px;\">한 번씩 주고받으며 대화해요 (내 차례 → 친구 차례)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "bodysignal") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:6px 2px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:50%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;\"><div style=\"font-size:34px;line-height:1;flex-shrink:0;\">🍚</div><div style=\"text-align:left;\"><div style=\"font-size:16px;font-weight:800;color:#D4728A;\">배고파요</div><div style=\"font-size:11px;color:#888;\">배가 꼬르륵</div></div></div></td><td style=\"width:50%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;\"><div style=\"font-size:34px;line-height:1;flex-shrink:0;\">🥤</div><div style=\"text-align:left;\"><div style=\"font-size:16px;font-weight:800;color:#D4728A;\">목말라요</div><div style=\"font-size:11px;color:#888;\">입이 말라요</div></div></div></td></tr><tr><td style=\"width:50%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;\"><div style=\"font-size:34px;line-height:1;flex-shrink:0;\">😴</div><div style=\"text-align:left;\"><div style=\"font-size:16px;font-weight:800;color:#D4728A;\">피곤해요</div><div style=\"font-size:11px;color:#888;\">눈이 무거워요</div></div></div></td><td style=\"width:50%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 8px;box-shadow:0 2px 6px rgba(212,114,138,0.1);display:flex;align-items:center;gap:10px;\"><div style=\"font-size:34px;line-height:1;flex-shrink:0;\">🥵</div><div style=\"text-align:left;\"><div style=\"font-size:16px;font-weight:800;color:#D4728A;\">더워요</div><div style=\"font-size:11px;color:#888;\">땀이 나요</div></div></div></td></tr></table><div style=\"text-align:center;font-size:12.5px;color:#888;margin-top:8px;\">몸이 보내는 신호를 알아차리고 말로 표현해요</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "receptive") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:6px 2px;\"><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">🪑</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">앉아요</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">🧍</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">일어서요</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">👏</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">박수 쳐요</div></div></td></tr><tr><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">🤲</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">주세요</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">👆</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">만져요</div></div></td><td style=\"width:33%;padding:5px;\"><div style=\"background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:10px 4px;text-align:center;box-shadow:0 2px 6px rgba(212,114,138,0.1);\"><div style=\"font-size:32px;line-height:1;\">🤗</div><div style=\"font-size:15px;font-weight:800;color:#3A2C30;margin-top:6px;\">이리 와요</div></div></td></tr></table><div style=\"text-align:center;font-size:12.5px;color:#888;margin-top:8px;\">말하는 지시를 듣고 그대로 해요 (지시 따르기)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "bodyparts") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"text-align:center;\"><svg width=\"100%\" viewBox=\"0 0 440 172\" xmlns=\"http://www.w3.org/2000/svg\"><defs><filter id=\"sh\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\"><feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"2\" flood-color=\"#D4728A\" flood-opacity=\"0.18\"/></filter></defs><path d=\"M176 84 q0 -48 44 -48 q44 0 44 48 q-13 -23 -44 -23 q-31 0 -44 23 z\" fill=\"#6B4A2A\"/><circle cx=\"220\" cy=\"90\" r=\"44\" fill=\"#FFE0C4\" filter=\"url(#sh)\"/><circle cx=\"176\" cy=\"90\" r=\"8\" fill=\"#FFE0C4\"/><circle cx=\"264\" cy=\"90\" r=\"8\" fill=\"#FFE0C4\"/><ellipse cx=\"204\" cy=\"82\" rx=\"8\" ry=\"6.5\" fill=\"#fff\"/><circle cx=\"204\" cy=\"82\" r=\"3.5\" fill=\"#3A2C30\"/><ellipse cx=\"236\" cy=\"82\" rx=\"8\" ry=\"6.5\" fill=\"#fff\"/><circle cx=\"236\" cy=\"82\" r=\"3.5\" fill=\"#3A2C30\"/><path d=\"M220 88 q-4 8 0 11 q4 -3 0 -11\" fill=\"#F0B583\"/><path d=\"M206 106 q14 11 28 0\" fill=\"none\" stroke=\"#C0392B\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><line x1=\"192\" y1=\"80\" x2=\"150\" y2=\"66\" stroke=\"#FF5A6E\" stroke-width=\"2\"/><rect x=\"104\" y=\"54\" width=\"44\" height=\"26\" rx=\"13\" fill=\"#FF5A6E\"/><text x=\"126\" y=\"72\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"14\" fill=\"#fff\" text-anchor=\"middle\">눈</text><line x1=\"248\" y1=\"80\" x2=\"290\" y2=\"66\" stroke=\"#9B6BFF\" stroke-width=\"2\"/><rect x=\"292\" y=\"54\" width=\"44\" height=\"26\" rx=\"13\" fill=\"#9B6BFF\"/><text x=\"314\" y=\"72\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"14\" fill=\"#fff\" text-anchor=\"middle\">귀</text><line x1=\"196\" y1=\"100\" x2=\"150\" y2=\"120\" stroke=\"#3FA0FF\" stroke-width=\"2\"/><rect x=\"104\" y=\"110\" width=\"44\" height=\"26\" rx=\"13\" fill=\"#3FA0FF\"/><text x=\"126\" y=\"128\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"14\" fill=\"#fff\" text-anchor=\"middle\">코</text><line x1=\"244\" y1=\"100\" x2=\"290\" y2=\"120\" stroke=\"#3FC66B\" stroke-width=\"2\"/><rect x=\"292\" y=\"110\" width=\"44\" height=\"26\" rx=\"13\" fill=\"#3FC66B\"/><text x=\"314\" y=\"128\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"14\" fill=\"#fff\" text-anchor=\"middle\">입</text><text x=\"220\" y=\"164\" font-family=\"Noto Sans CJK KR\" font-weight=\"800\" font-size=\"13.5\" fill=\"#D4728A\" text-anchor=\"middle\">\"눈 어디 있어요?\" 물으면 짚어요 (신체 부위)</text></svg></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "jointattn") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:14px 4px;text-align:center;\"><div style=\"display:inline-flex;align-items:center;gap:14px;\"><span style=\"font-size:60px;line-height:1;\">👉</span><span style=\"font-size:64px;line-height:1;\">⭐</span></div><div style=\"font-size:16px;font-weight:800;color:#D4728A;margin-top:14px;\">\"저기 봐!\" 가리키는 곳을 함께 봐요</div><div style=\"font-size:12.5px;color:#888;margin-top:4px;\">선생님이 가리키는 것을 아이도 같이 보기 (공동주의)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "eyecontact") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:14px 4px;text-align:center;\"><div style=\"display:inline-flex;align-items:center;gap:10px;\"><span style=\"font-size:56px;line-height:1;\">👩‍🏫</span><span style=\"font-size:34px;line-height:1;\">👀</span><span style=\"font-size:56px;line-height:1;\">🧒</span></div><div style=\"font-size:16px;font-weight:800;color:#D4728A;margin-top:14px;\">\"나 봐!\" 눈을 마주 봐요</div><div style=\"font-size:12.5px;color:#888;margin-top:4px;\">선생님과 아이가 서로 눈을 보기 (눈맞춤)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "imitate") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:8px 4px;\"><div style=\"display:flex;justify-content:space-between;font-size:11px;font-weight:700;color:#888;padding:0 6px 2px;\"><span>위: 선생님</span><span>아래: 아이가 따라해요</span></div><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"text-align:center;vertical-align:middle;width:33%;\"><div style=\"font-size:42px;line-height:1.15;\">🙌</div><div style=\"font-size:22px;color:#3FC66B;line-height:1;\">↓</div><div style=\"font-size:42px;line-height:1.15;\">🙌</div><div style=\"font-size:13px;font-weight:800;color:#3A2C30;margin-top:5px;\">만세!</div></td><td style=\"text-align:center;vertical-align:middle;width:33%;\"><div style=\"font-size:42px;line-height:1.15;\">🙆</div><div style=\"font-size:22px;color:#3FC66B;line-height:1;\">↓</div><div style=\"font-size:42px;line-height:1.15;\">🙆</div><div style=\"font-size:13px;font-weight:800;color:#3A2C30;margin-top:5px;\">머리 위 동그라미</div></td><td style=\"text-align:center;vertical-align:middle;width:33%;\"><div style=\"font-size:42px;line-height:1.15;\">✌️</div><div style=\"font-size:22px;color:#3FC66B;line-height:1;\">↓</div><div style=\"font-size:42px;line-height:1.15;\">✌️</div><div style=\"font-size:13px;font-weight:800;color:#3A2C30;margin-top:5px;\">브이!</div></td></tr></table><div style=\"text-align:center;font-size:13px;font-weight:800;color:#D4728A;margin-top:8px;\">선생님 동작을 똑같이 따라 해요 (동작 모방)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "opposite") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:6px 2px;\"><div style=\"display:flex;align-items:center;background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:9px 14px;margin-bottom:8px;\"><div style=\"flex:1;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:34px;height:34px;border-radius:50%;background:#FF8A3D;vertical-align:middle;\"></span></div><div style=\"font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;\">커요</div></div><div style=\"flex:0 0 40px;text-align:center;font-size:22px;color:#F5A0B1;font-weight:900;\">↔</div><div style=\"flex:1;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:16px;height:16px;border-radius:50%;background:#FF8A3D;vertical-align:middle;\"></span></div><div style=\"font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;\">작아요</div></div></div><div style=\"display:flex;align-items:center;background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:9px 14px;margin-bottom:8px;\"><div style=\"flex:1;text-align:center;\"><div style=\"line-height:1;\"><span style=\"font-size:15px;letter-spacing:1px;color:#3FC66B;\">●●●●●●</span></div><div style=\"font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;\">많아요</div></div><div style=\"flex:0 0 40px;text-align:center;font-size:22px;color:#F5A0B1;font-weight:900;\">↔</div><div style=\"flex:1;text-align:center;\"><div style=\"line-height:1;\"><span style=\"font-size:15px;letter-spacing:1px;color:#3FC66B;\">●●</span></div><div style=\"font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;\">적어요</div></div></div><div style=\"display:flex;align-items:center;background:#fff;border:2px solid #F5A0B1;border-radius:14px;padding:9px 14px;margin-bottom:8px;\"><div style=\"flex:1;text-align:center;\"><div style=\"line-height:1;\"><span style=\"font-size:20px;\">🟣🟣</span></div><div style=\"font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;\">같아요</div></div><div style=\"flex:0 0 40px;text-align:center;font-size:22px;color:#F5A0B1;font-weight:900;\">↔</div><div style=\"flex:1;text-align:center;\"><div style=\"line-height:1;\"><span style=\"font-size:20px;\">🟣🟨</span></div><div style=\"font-size:14px;font-weight:800;color:#3A2C30;margin-top:4px;\">달라요</div></div></div><div style=\"text-align:center;font-size:12.5px;color:#888;margin-top:6px;\">반대되는 개념을 짝지어 배워요</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "sorting") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"padding:6px 2px;\"><div style=\"font-size:13px;font-weight:800;color:#D4728A;margin:0 0 2px 6px;\">색깔 맞추기</div><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:36px;height:36px;border-radius:50%;background:#FF5A6E;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">빨강</div></td><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:36px;height:36px;border-radius:50%;background:#3FA0FF;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">파랑</div></td><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:36px;height:36px;border-radius:50%;background:#FFCB2E;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">노랑</div></td><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:36px;height:36px;border-radius:50%;background:#3FC66B;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">초록</div></td></tr></table><div style=\"font-size:13px;font-weight:800;color:#D4728A;margin:8px 0 2px 6px;\">모양 맞추기</div><table style=\"width:100%;border-collapse:collapse;table-layout:fixed;\"><tr><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:36px;height:36px;border-radius:50%;background:#FF9DBB;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">동그라미</div></td><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:34px;height:34px;border-radius:7px;background:#8AC7FF;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">네모</div></td><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"display:inline-block;width:0;height:0;border-left:19px solid transparent;border-right:19px solid transparent;border-bottom:34px solid #FFCB2E;\"></span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">세모</div></td><td style=\"width:25%;padding:6px;text-align:center;\"><div style=\"line-height:1;\"><span style=\"font-size:38px;line-height:1;color:#3FC66B;\">★</span></div><div style=\"font-size:12px;font-weight:700;color:#3A2C30;margin-top:5px;\">별</div></td></tr></table><div style=\"text-align:center;font-size:12.5px;color:#888;margin-top:8px;\">같은 색·같은 모양끼리 모아요 (분류)</div></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "counting") {
    return (
      <CardFrame title={card.title}>
        <div dangerouslySetInnerHTML={{ __html: "<div style=\"text-align:center;\"><svg width=\"100%\" viewBox=\"0 0 440 220\" xmlns=\"http://www.w3.org/2000/svg\"><defs><filter id=\"sh\" x=\"-20%\" y=\"-20%\" width=\"140%\" height=\"140%\"><feDropShadow dx=\"0\" dy=\"2\" stdDeviation=\"2\" flood-color=\"#D4728A\" flood-opacity=\"0.18\"/></filter></defs><circle cx=\"201\" cy=\"24\" r=\"16\" fill=\"#FF9DBB\" filter=\"url(#sh)\"/><text x=\"201\" y=\"30\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"17\" fill=\"#fff\" text-anchor=\"middle\">1</text><circle cx=\"245\" cy=\"24\" r=\"10\" fill=\"#FF5A6E\"/><circle cx=\"186\" cy=\"62\" r=\"16\" fill=\"#8AC7FF\" filter=\"url(#sh)\"/><text x=\"186\" y=\"68\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"17\" fill=\"#fff\" text-anchor=\"middle\">2</text><circle cx=\"230\" cy=\"62\" r=\"10\" fill=\"#3FA0FF\"/><circle cx=\"260\" cy=\"62\" r=\"10\" fill=\"#3FA0FF\"/><circle cx=\"171\" cy=\"100\" r=\"16\" fill=\"#FFD966\" filter=\"url(#sh)\"/><text x=\"171\" y=\"106\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"17\" fill=\"#fff\" text-anchor=\"middle\">3</text><circle cx=\"215\" cy=\"100\" r=\"10\" fill=\"#E0A800\"/><circle cx=\"245\" cy=\"100\" r=\"10\" fill=\"#E0A800\"/><circle cx=\"275\" cy=\"100\" r=\"10\" fill=\"#E0A800\"/><circle cx=\"156\" cy=\"138\" r=\"16\" fill=\"#7BE89B\" filter=\"url(#sh)\"/><text x=\"156\" y=\"144\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"17\" fill=\"#fff\" text-anchor=\"middle\">4</text><circle cx=\"200\" cy=\"138\" r=\"10\" fill=\"#3FC66B\"/><circle cx=\"230\" cy=\"138\" r=\"10\" fill=\"#3FC66B\"/><circle cx=\"260\" cy=\"138\" r=\"10\" fill=\"#3FC66B\"/><circle cx=\"290\" cy=\"138\" r=\"10\" fill=\"#3FC66B\"/><circle cx=\"141\" cy=\"176\" r=\"16\" fill=\"#C9AEFF\" filter=\"url(#sh)\"/><text x=\"141\" y=\"182\" font-family=\"Noto Sans CJK KR\" font-weight=\"900\" font-size=\"17\" fill=\"#fff\" text-anchor=\"middle\">5</text><circle cx=\"185\" cy=\"176\" r=\"10\" fill=\"#9B6BFF\"/><circle cx=\"215\" cy=\"176\" r=\"10\" fill=\"#9B6BFF\"/><circle cx=\"245\" cy=\"176\" r=\"10\" fill=\"#9B6BFF\"/><circle cx=\"275\" cy=\"176\" r=\"10\" fill=\"#9B6BFF\"/><circle cx=\"305\" cy=\"176\" r=\"10\" fill=\"#9B6BFF\"/><text x=\"220\" y=\"214\" font-family=\"Noto Sans CJK KR\" font-size=\"13\" fill=\"#5A5A66\" text-anchor=\"middle\">숫자만큼 하나씩 세어요 (1·2·3·4·5)</text></svg></div>" }} />
      </CardFrame>
    );
  }
  if (card.type === "compare") {
    // 대비 카드: 왼쪽(부정)/오른쪽(긍정)
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "flex", gap: 12 }}>
          {card.sides.map((s, i) => {
            const good = s.good;
            const col = good ? "#7BB07B" : "#E57A8A";
            const bg = good ? "#F2F9F2" : "#FDF2F4";
            return (
              <div key={i} style={{ flex: 1, borderRadius: 16, overflow: "hidden", border: `2px solid ${col}55`, background: bg }}>
                <div style={{ background: col, color: "#fff", fontSize: 13.5, fontWeight: 800, textAlign: "center", padding: "8px 4px" }}>{good ? "◯ " : "✕ "}{s.label}</div>
                <div style={{ padding: "14px 8px", textAlign: "center" }}>
                  <div style={{ fontSize: 34, marginBottom: 8, lineHeight: 1 }}>{s.emoji}</div>
                  <div style={{ fontSize: 12.5, color: "#5A4A4E", lineHeight: 1.5 }}>{s.desc}</div>
                </div>
              </div>
            );
          })}
        </div>
      </CardFrame>
    );
  }
  if (card.type === "bigstep") {
    // 먼저-그다음 큰 카드
    const cols = ["#5B8BB5", "#7BB07B", "#C99A4B"];
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
          {card.steps.map((s, i) => {
            const col = cols[i % cols.length];
            return (
              <React.Fragment key={i}>
                <div style={{ flex: 1, borderRadius: 14, overflow: "hidden", border: `2px solid ${col}`, background: "#fff", textAlign: "center", minWidth: 90 }}>
                  <div style={{ background: col, color: "#fff", fontSize: 13, fontWeight: 800, padding: "6px 4px" }}>{s.head}</div>
                  <div style={{ padding: "16px 8px" }}>
                    <div style={{ fontSize: 38, lineHeight: 1, marginBottom: 8 }}>{s.emoji}</div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: "#3A2C30" }}>{s.label}</div>
                  </div>
                </div>
                {i < card.steps.length - 1 && <span style={{ fontSize: 26, color: "#D4728A", flexShrink: 0 }}>{"\u25B6"}</span>}
              </React.Fragment>
            );
          })}
        </div>
      </CardFrame>
    );
  }
  if (card.type === "photoslot") {
    // 사진 넣는 빈 칸 (arrow=false면 화살표 없이 선택지처럼 나란히)
    const showArrow = card.arrow !== false;
    const slotColors = [["#E8EDF7", "#9CB0DE"], ["#FBEAEE", "#E0A0B0"], ["#EAF5EC", "#9CCBA0"]];
    const photos = card.photos || [];
    return (
      <CardFrame title={card.title}>
        <div style={{ fontSize: 11.5, color: "#9A8A8F", marginBottom: 10, textAlign: "center" }}>
          {slotEditable ? "각 칸의 📷 를 눌러 사진을 넣으세요. (안 넣으면 인쇄 후 손으로 붙일 수 있어요)" : "빈 칸에 실제 사진을 인쇄해 붙이거나, 편집에서 사진을 넣으세요."}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "center" }}>
          {card.slots.map((s, i) => {
            const [bg, bd] = slotColors[i % slotColors.length];
            const photo = photos[i];
            return (
              <React.Fragment key={i}>
                <div style={{ flex: "0 0 auto", width: 110, textAlign: "center" }}>
                  <div style={{ position: "relative", width: 110, height: 110, borderRadius: 14, background: photo ? "#fff" : bg, border: `2px ${photo ? "solid" : "dashed"} ${bd}`, display: "flex", alignItems: "center", justifyContent: "center", color: "#B0A0A8", fontSize: 26, overflow: "hidden" }}>
                    {photo
                      ? <PhotoImg src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                      : "📷"}
                    {slotEditable && (
                      <button onClick={() => onSlotPhoto(i)} title="사진 넣기"
                        style={{ position: "absolute", bottom: 4, right: 4, fontSize: 11, fontWeight: 700, background: "rgba(212,114,138,0.92)", color: "#fff", border: "none", borderRadius: 7, padding: "3px 8px", cursor: "pointer" }}>
                        {photo ? "변경" : "📷 넣기"}
                      </button>
                    )}
                    {slotEditable && photo && (
                      <button onClick={() => onSlotPhoto(i, true)} title="사진 빼기"
                        style={{ position: "absolute", top: 4, right: 4, width: 20, height: 20, borderRadius: "50%", border: "none", background: "#C56", color: "#fff", cursor: "pointer", fontSize: 12, lineHeight: 1 }}>×</button>
                    )}
                  </div>
                  {s ? <div style={{ fontSize: 15, fontWeight: 800, color: "#3A2C30", marginTop: 8 }}>{s}</div> : null}
                </div>
                {showArrow && i < card.slots.length - 1 && <span style={{ fontSize: 24, color: "#8A8A8A", flexShrink: 0 }}>{"\u2192"}</span>}
              </React.Fragment>
            );
          })}
        </div>
      </CardFrame>
    );
  }
  if (card.type === "team") {
    // 한 팀 다이어그램 (양쪽 인물 + 가운데 메시지)
    return (
      <CardFrame title={card.title}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "center" }}>
          <div style={{ textAlign: "center", flex: "0 0 auto" }}>
            <div style={{ width: 64, height: 64, borderRadius: "50%", background: "#E8EDF7", border: "3px solid #9CB0DE", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, margin: "0 auto" }}>{card.left.emoji}</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#3A2C30", marginTop: 6 }}>{card.left.label}</div>
            {card.left.sub && <div style={{ fontSize: 11, color: "#9A8A8F" }}>{card.left.sub}</div>}
          </div>
          <div style={{ flex: 1, textAlign: "center", minWidth: 80 }}>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#C4557A", marginBottom: 4 }}>{card.center}</div>
            <div style={{ fontSize: 20, color: "#D4728A" }}>{"\u25C0\u2015\u25B6"}</div>
          </div>
          <div style={{ textAlign: "center", flex: "0 0 auto" }}>
            <div style={{ width: 64, height: 64, borderRadius: "50%", background: "#FBEAEE", border: "3px solid #E0A0B0", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, margin: "0 auto" }}>{card.right.emoji}</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#3A2C30", marginTop: 6 }}>{card.right.label}</div>
            {card.right.sub && <div style={{ fontSize: 11, color: "#9A8A8F" }}>{card.right.sub}</div>}
          </div>
        </div>
      </CardFrame>
    );
  }
  return null;
}

// 편집 모드에서 카드 + 슬롯 사진 넣기를 감싸는 래퍼
function EditableVisualCard({ card, cardIndex, onRemove, onSlotPhoto }) {
  const fileRef = React.useRef(null);
  const pendingSlot = React.useRef(null);
  const [err, setErr] = useState("");
  const isPhotoslot = card.type === "photoslot";

  const handleSlot = (slotIdx, remove) => {
    if (remove) { onSlotPhoto(cardIndex, slotIdx, null); return; }
    pendingSlot.current = slotIdx;
    fileRef.current && fileRef.current.click();
  };
  const onFile = async (e) => {
    setErr("");
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const slot = pendingSlot.current;
      const ref = await storeBipPhoto(await compressImage(file, 1200, 0.88));
      onSlotPhoto(cardIndex, slot, ref);
    } catch (er) { setErr("사진을 넣지 못했습니다: " + er.message); }
  };
  return (
    <div style={{ position: "relative" }}>
      <button onClick={() => onRemove(cardIndex)} title="이 카드 빼기"
        style={{ position: "absolute", top: 4, right: 4, zIndex: 3, width: 24, height: 24, borderRadius: "50%", border: "none", background: "#C56", color: "#fff", cursor: "pointer", fontSize: 14 }}>×</button>
      {isPhotoslot && <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={onFile} />}
      <VisualCard card={card} slotEditable={isPhotoslot} onSlotPhoto={handleSlot} />
      {err && <div style={{ fontSize: 11, color: "#C04040", marginTop: 4 }}>{err}</div>}
    </div>
  );
}

// 카드 라이브러리에서 골라 추가하는 선택기
function CardPicker({ onAdd }) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState(CARD_CATEGORIES[0]);
  if (!open) {
    return (
      <button onClick={() => setOpen(true)}
        style={{ marginTop: 12, fontSize: 13, color: PKD, background: "#fff", border: `1.5px dashed ${PK}`, borderRadius: 10, padding: "10px 16px", cursor: "pointer", fontWeight: 700, width: "100%" }}>
        + 카드 라이브러리에서 추가
      </button>
    );
  }
  const cards = CARD_LIBRARY.filter((c) => c.category === cat);
  return (
    <div style={{ marginTop: 12, border: `1.5px solid ${PKL}`, borderRadius: 12, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 14px", background: PKL }}>
        <span style={{ fontSize: 13, fontWeight: 800, color: PKD }}>카드 추가</span>
        <button onClick={() => setOpen(false)} style={{ fontSize: 12, color: MUTE, background: "none", border: "none", cursor: "pointer", fontWeight: 700 }}>닫기</button>
      </div>
      {/* 카테고리 탭 */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "10px 14px 4px" }}>
        {CARD_CATEGORIES.map((c) => (
          <button key={c} onClick={() => setCat(c)}
            style={{ fontSize: 12, fontWeight: 700, padding: "5px 11px", borderRadius: 14, cursor: "pointer",
              border: `1.5px solid ${cat === c ? PKD : PKL}`, background: cat === c ? PKD : "#fff", color: cat === c ? "#fff" : MUTE }}>{c}</button>
        ))}
      </div>
      {/* 해당 카테고리 카드 목록 */}
      <div style={{ padding: 14, display: "grid", gap: 10, maxHeight: 340, overflowY: "auto" }}>
        {cards.map((card) => (
          <div key={card.id} style={{ position: "relative" }}>
            <VisualCard card={card} />
            <button onClick={() => onAdd({ ...card })}
              style={{ position: "absolute", top: 8, right: 8, zIndex: 2, fontSize: 12, fontWeight: 800, color: "#fff", background: "#5C9A72", border: "none", borderRadius: 8, padding: "5px 12px", cursor: "pointer" }}>+ 추가</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// AI가 쓰는 동안: 몇 초 지났는지와 대략 얼마나 남았는지 보여 준다 (멈춘 건지 쓰는 중인지 알 수 있게)
const sameList = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
// 편집 저장용: 다듬은 목록이 기준 글과 같으면 빈 목록(= 기준 글을 따라감)
const changedList = (arr, base) => { const v = (arr || []).map((s) => String(s).trim()).filter(Boolean); return sameList(v, base) ? [] : v; };
const sameSecs = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
// AI 글·편집본이 지금 2차 기능으로 만든 것인지: 기록해 둔 것이 있으면 그것으로, 없으면(예전 것) 글 안의 [2차·○○] 표시로 판단
function secsDiffer(o, secs) {
  if (!o) return false;
  if (Array.isArray(o._secs)) return !sameSecs(o._secs, secs);
  const items = [o.antecedent, o.replacement, o.consequence].filter(Array.isArray).flat();
  if (!items.length) return false;
  const have = new Set(items.map((t) => (String(t).match(/^\[2차·([^\]]+)\]/) || [])[1]).filter(Boolean));
  const want = new Set((secs || []).map((f) => UNIFIED_FUNC_NAME[f].split(" (")[0]));
  return [...want].some((x) => !have.has(x)) || [...have].some((x) => !want.has(x));
}

// 지금 화면에 어떤 글이 보이는지 한 줄로 알려 준다 (전문가용·부모님용 공통)
function TextSourceBar({ source, parts, hasEdit, readOnly, onApplyAi, onUndo, onReset, secOff }) {
  const look = {
    base: { icon: "📄", text: "기본 문안", bg: "#F6F6F8", bd: "#E2E2E8", fg: "#5A5A66" },
    ai: { icon: "✨", text: "AI 글", bg: "#F5F0FA", bd: "#D9C9F0", fg: "#6B5B8A" },
    edit: { icon: "✏️", text: "직접 고친 글", bg: "#FFF9E9", bd: "#F0DDA8", fg: "#8A6D3B" },
  }[source];
  const link = { fontSize: 11, color: MUTE, background: "none", border: "none", cursor: "pointer", fontWeight: 700, padding: 0 };
  return (
    <div data-testid="text-source" data-source={source} style={{ background: look.bg, border: `1px solid ${look.bd}`, borderRadius: 8, padding: "7px 12px", marginBottom: 8, fontSize: 12, color: look.fg, lineHeight: 1.6 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span>{look.icon} 지금 {parts}: <b>{look.text}</b>
          {hasEdit && source !== "edit" && <span style={{ color: MUTE }}> · 직접 넣은 사진·카드·가설 등은 그대로</span>}</span>
        {!readOnly && (onUndo || onReset) && (
          <span style={{ marginLeft: "auto", display: "flex", gap: 10 }}>
            {onUndo && <button onClick={onUndo} style={{ ...link, color: "#8A6FB0" }}>↶ 방금 바꾼 것 되돌리기</button>}
            {onReset && <button onClick={onReset} style={link}>원래대로</button>}
          </span>
        )}
      </div>
      {secOff && (
        <div data-testid="sec-off" style={{ marginTop: 6, fontSize: 11.5, color: "#B5533C", fontWeight: 700 }}>
          ⚠ 고친 글 속 2차 기능 중재가 1번 칸의 2차 기능과 맞지 않습니다. "원래대로"를 누르거나 편집에서 맞춰 고쳐 주세요.
        </div>
      )}
      {!readOnly && onApplyAi && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          <span style={{ fontSize: 11.5 }}>AI 글도 만들어져 있어요. 누르면 직접 고친 {parts} 글이 AI 글로 바뀝니다. 사진·카드는 그대로예요.</span>
          <button onClick={onApplyAi} style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, color: "#fff", background: "#8A6FB0", border: "none", borderRadius: 7, padding: "5px 10px", cursor: "pointer" }}>✨ AI 글로 바꾸기</button>
        </div>
      )}
    </div>
  );
}

function AiProgress({ typical = 40, limit = 90 }) {
  const [sec, setSec] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setSec(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const pct = Math.min(95, Math.round((1 - Math.exp(-sec / (typical * 0.6))) * 100)); // 끝날 때까지 95%를 넘지 않게
  const left = Math.max(0, typical - sec);
  const msg = sec < typical
    ? `보통 ${typical}초쯤 걸립니다 · 약 ${left}초 남음`
    : sec < limit ? `조금 더 걸리고 있습니다 · ${limit}초가 넘으면 자동으로 멈추고 알려 드립니다` : "곧 끝나거나 멈춥니다";
  return (
    <div style={{ marginTop: 10, padding: "10px 14px", background: "#F5F0FA", border: "1px solid #D9C9F0", borderRadius: 10 }}>
      <div style={{ display: "flex", alignItems: "center", fontSize: 12.5, color: "#6B5B8A", fontWeight: 700 }}>
        <span>✨ AI가 쓰는 중… {sec}초 지남</span>
        <span style={{ marginLeft: "auto", fontWeight: 400, fontSize: 11.5 }}>{pct}%</span>
      </div>
      <div style={{ height: 6, background: "#E8DFF5", borderRadius: 3, marginTop: 7, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: "#8A6FB0", borderRadius: 3, transition: "width 0.5s" }} />
      </div>
      <div style={{ fontSize: 11, color: "#8A6FB0", marginTop: 6 }}>{msg} · 이 화면을 닫지 말고 기다려 주세요.</div>
    </div>
  );
}

function BIPBlock({ num, title, children, accent }) {
  return (
    <div style={{ marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span style={{ flexShrink: 0, width: 24, height: 24, borderRadius: 7, background: accent ? PKD : PK, color: "#fff", fontSize: 13, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{num}</span>
        <span style={{ fontWeight: 700, fontSize: 14.5 }}>{title}</span>
      </div>
      <div style={{ paddingLeft: 32 }}>{children}</div>
    </div>
  );
}

// base(배열)를 주면, 그 안에 없는 문장(AI가 쓰거나 고친 문장)을 노란색으로 표시한다 — 원장 확인용
// 맨 위 ※·앞쪽 2차 줄은 그대로 두고, 그 뒤의 [2차·○○] 줄은 작은 제목 아래로 모은다
function groupSecItems(items) {
  const TAG = /^\[2차·([^\]]+)\]\s*/;
  // 앞쪽에 먼저 놓인 2차 줄(통증 먼저 확인 등)은 작은 제목을 단 채 맨 위에 둔다
  const top = [], first = [], main = [], groups = [];
  let lead = true;
  (items || []).forEach((t) => {
    const m = String(t).match(TAG);
    if (lead && /^※/.test(t) && !first.length) { top.push(t); return; }
    if (!m) { lead = false; main.push(t); return; }
    const bucket = lead ? first : groups;
    let g = bucket.find((x) => x.label === m[1]);
    if (!g) bucket.push(g = { label: m[1], items: [] });
    g.items.push({ text: String(t).replace(TAG, ""), orig: t });
  });
  return { top, first, main, groups };
}

function BulletList({ items, base, primary = "" }) {
  if (!base) {
    const G = groupSecItems(items);
    if (G.groups.length || G.first.length) {
      const row = (t, k) => (
        <div key={k} style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.6 }}>
          <span style={{ color: PK, flexShrink: 0, fontWeight: 800 }}>·</span><span>{t}</span>
        </div>
      );
      return (
        <div style={{ display: "grid", gap: 8 }}>
          {G.top.map((t, i) => row(t, "t" + i))}
          {[...G.first.map((g) => ({ ...g, k: "f" })), { main: true }, ...G.groups.map((g) => ({ ...g, k: "g" }))].map((g) => g.main ? [
            ...(G.first.length && primary && G.main.length ? [<div key="ph" style={{ fontSize: 12, fontWeight: 800, color: "#7A5A66", borderBottom: "1px dashed #E2C6CF", paddingBottom: 3, marginTop: 6 }}>1차 기능 · {primary}</div>] : []),
            ...G.main.map((t, i) => row(t, "m" + i))] : (
            <div key={g.k + g.label} style={{ display: "grid", gap: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#7A5A66", borderBottom: "1px dashed #E2C6CF", paddingBottom: 3, marginTop: 6 }}>2차 기능 · {g.label}</div>
              {g.items.map((x, i) => row(x.text, g.label + i))}
            </div>
          ))}
        </div>
      );
    }
  }
  const baseSet = base ? new Set(base) : null;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {items.map((t, i) => {
        const changed = baseSet && !baseSet.has(t);
        return (
          <div key={i} style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.6, opacity: baseSet && !changed ? 0.55 : 1, ...(changed ? { background: "#FFF4C2", borderRadius: 6, padding: "4px 6px", margin: "0 -6px" } : {}) }}>
            <span style={{ color: PK, flexShrink: 0, fontWeight: 800 }}>·</span>
            <span>{changed && <b style={{ fontSize: 10.5, color: "#8A6D1E", marginRight: 4 }}>[바뀜]</b>}{t}</span>
          </div>
        );
      })}
      {baseSet && base.filter((b) => !items.includes(b)).map((b, i) => (
        <div key={"m" + i} style={{ display: "flex", gap: 8, fontSize: 12.5, lineHeight: 1.6, color: "#A0602E", background: "#FBEFE6", borderRadius: 6, padding: "4px 6px", margin: "0 -6px" }}>
          <span style={{ flexShrink: 0, fontWeight: 800 }}>·</span>
          <span><b style={{ fontSize: 10.5, marginRight: 4 }}>[빠짐]</b><span style={{ textDecoration: "line-through" }}>{b}</span></span>
        </div>
      ))}
    </div>
  );
}

// 편집 가능한 항목 리스트 (선행·대체·후속용)
function EditableList({ items, onChange, onAdd, onRemove }) {
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {items.map((t, i) => (
        <div key={i} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
          <span style={{ color: PK, flexShrink: 0, fontWeight: 800, marginTop: 8 }}>·</span>
          <textarea value={t} onChange={(e) => onChange(i, e.target.value)} rows={Math.max(1, Math.ceil((t.length || 1) / 34))}
            style={{ flex: 1, fontSize: 13.5, lineHeight: 1.6, padding: "7px 9px", border: `1px solid ${PKL}`, borderRadius: 8, fontFamily: "inherit", color: INK, resize: "vertical" }} />
          <button onClick={() => onRemove(i)} title="삭제"
            style={{ flexShrink: 0, width: 26, height: 26, marginTop: 4, borderRadius: 6, border: `1px solid ${PKL}`, background: "#fff", color: "#C56", cursor: "pointer", fontSize: 14, lineHeight: 1 }}>×</button>
        </div>
      ))}
      <button onClick={onAdd}
        style={{ justifySelf: "start", fontSize: 12, color: PKD, background: "#fff", border: `1px dashed ${PK}`, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontWeight: 700 }}>+ 항목 추가</button>
    </div>
  );
}

// 편집 가능한 텍스트 (가설·의미용)
function EditableText({ value, onChange }) {
  return (
    <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={Math.max(2, Math.ceil((value.length || 1) / 40))}
      style={{ width: "100%", fontSize: 13.5, lineHeight: 1.7, padding: "9px 11px", border: `1px solid ${PKL}`, borderRadius: 8, fontFamily: "inherit", color: INK, resize: "vertical", boxSizing: "border-box" }} />
  );
}

// 사진 보기 (읽기 전용, 화면용)
function PhotoStrip({ photos }) {
  if (!photos || !photos.length) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
      {photos.map((src, i) => (
        <PhotoImg key={i} src={src} alt={`설명 사진 ${i + 1}`}
          style={{ width: 120, height: 120, objectFit: "cover", borderRadius: 10, border: `1px solid ${PKL}` }} />
      ))}
    </div>
  );
}

// 사진 편집 (업로드/삭제)
function PhotoEditor({ photos, onAdd, onRemove }) {
  const inputRef = React.useRef(null);
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: photos.length ? 8 : 0 }}>
        {photos.map((src, i) => (
          <div key={i} style={{ position: "relative" }}>
            <PhotoImg src={src} alt={`사진 ${i + 1}`} style={{ width: 100, height: 100, objectFit: "cover", borderRadius: 10, border: `1px solid ${PKL}` }} />
            <button onClick={() => onRemove(i)} title="삭제"
              style={{ position: "absolute", top: -7, right: -7, width: 22, height: 22, borderRadius: "50%", border: "none", background: "#C56", color: "#fff", cursor: "pointer", fontSize: 13, lineHeight: 1 }}>×</button>
          </div>
        ))}
      </div>
      <input ref={inputRef} type="file" accept="image/*" multiple style={{ display: "none" }}
        onChange={(e) => { onAdd(e.target.files); e.target.value = ""; }} />
      <button onClick={() => inputRef.current && inputRef.current.click()}
        style={{ fontSize: 12, color: PKD, background: "#fff", border: `1px dashed ${PK}`, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontWeight: 700 }}>📷 사진 추가</button>
    </div>
  );
}

// 부모님용 쉬운 뷰
function ParentView({ topBox = null, school = false, flags = null, reviewBase = null, content, childName, visualCards, draftVisualCards, onRemoveCard, onAddCard, onSlotPhoto, editing, draft, photos, onField, onItem, onAddItem, onRemoveItem, onAddPhotos, onRemovePhoto }) {
  const nm = displayName(childName, !!(flags && flags.teen));
  const ph = photos || { prevent: [], teach: [], respond: [] };
  const Block = ({ title, desc, items, bg, accent, secKey }) => (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <span style={{ fontWeight: 800, fontSize: 15, color: accent }}>{title}</span>
      </div>
      {/* 설명형(why) */}
      {desc !== undefined ? (
        editing
          ? <textarea value={draft.why} onChange={(e) => onField("why", e.target.value)} rows={Math.max(2, Math.ceil((draft.why.length || 1) / 34))}
              style={{ width: "100%", fontSize: 13.5, lineHeight: 1.8, padding: "12px 14px", border: `1px solid ${accent}55`, borderRadius: 12, fontFamily: "inherit", color: INK, resize: "vertical", boxSizing: "border-box", background: bg }} />
          : <div style={{ fontSize: 13.5, lineHeight: 1.8, color: INK, background: reviewBase && desc !== reviewBase.why ? "#FFF4C2" : bg, borderRadius: 12, padding: "14px 16px" }}>{reviewBase && desc !== reviewBase.why && <b style={{ fontSize: 10.5, color: "#8A6D1E", marginRight: 4 }}>[바뀜]</b>}{desc}</div>
      ) : null}
      {/* 목록형(prevent/teach/respond) */}
      {items !== undefined ? (
        editing ? (
          <div style={{ display: "grid", gap: 8 }}>
            {draft[secKey].map((t, i) => (
              <div key={i} style={{ display: "flex", gap: 6, alignItems: "flex-start" }}>
                <span style={{ flexShrink: 0, color: accent, fontWeight: 800, marginTop: 9 }}>{i + 1}</span>
                <textarea value={t} onChange={(e) => onItem(secKey, i, e.target.value)} rows={Math.max(1, Math.ceil((t.length || 1) / 30))}
                  style={{ flex: 1, fontSize: 13.5, lineHeight: 1.7, padding: "9px 11px", border: `1px solid ${accent}55`, borderRadius: 10, fontFamily: "inherit", color: INK, resize: "vertical", background: bg }} />
                <button onClick={() => onRemoveItem(secKey, i)} title="삭제"
                  style={{ flexShrink: 0, width: 26, height: 26, marginTop: 5, borderRadius: 6, border: `1px solid ${accent}55`, background: "#fff", color: "#C56", cursor: "pointer", fontSize: 14 }}>×</button>
              </div>
            ))}
            <button onClick={() => onAddItem(secKey)}
              style={{ justifySelf: "start", fontSize: 12, color: accent, background: "#fff", border: `1px dashed ${accent}`, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontWeight: 700 }}>+ 항목 추가</button>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {items.map((t, i) => {
              const changed = reviewBase && secKey && !(reviewBase[secKey] || []).includes(t);
              return (
                <div key={i} style={{ display: "flex", gap: 10, fontSize: 13.5, lineHeight: 1.7, background: changed ? "#FFF4C2" : bg, borderRadius: 12, padding: "12px 14px", opacity: reviewBase && !changed ? 0.6 : 1 }}>
                  <span style={{ flexShrink: 0, color: accent, fontWeight: 800 }}>{i + 1}</span>
                  <span>{changed && <b style={{ fontSize: 10.5, color: "#8A6D1E", marginRight: 4 }}>[바뀜]</b>}{t}</span>
                </div>
              );
            })}
            {reviewBase && secKey && (reviewBase[secKey] || []).filter((b) => !items.includes(b)).map((b, i) => (
              <div key={"m" + i} style={{ display: "flex", gap: 10, fontSize: 12.5, lineHeight: 1.6, color: "#A0602E", background: "#FBEFE6", borderRadius: 12, padding: "10px 14px" }}>
                <span style={{ flexShrink: 0, fontWeight: 800 }}>·</span>
                <span><b style={{ fontSize: 10.5, marginRight: 4 }}>[빠짐]</b><span style={{ textDecoration: "line-through" }}>{b}</span></span>
              </div>
            ))}
          </div>
        )
      ) : null}
      {/* 사진 (설명형 블록엔 사진 없음: secKey 있을 때만) */}
      {secKey ? (
        editing ? (
          <div style={{ marginTop: 10 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: draft.photos[secKey].length ? 8 : 0 }}>
              {draft.photos[secKey].map((src, i) => (
                <div key={i} style={{ position: "relative" }}>
                  <PhotoImg src={src} alt={`사진 ${i + 1}`} style={{ width: 100, height: 100, objectFit: "cover", borderRadius: 10, border: `1px solid ${accent}55` }} />
                  <button onClick={() => onRemovePhoto(secKey, i)} style={{ position: "absolute", top: -7, right: -7, width: 22, height: 22, borderRadius: "50%", border: "none", background: "#C56", color: "#fff", cursor: "pointer", fontSize: 13 }}>×</button>
                </div>
              ))}
            </div>
            <PhotoPickBtn accent={accent} onPick={(fl) => onAddPhotos(secKey, fl)} />
          </div>
        ) : (
          (ph[secKey] && ph[secKey].length) ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
              {ph[secKey].map((src, i) => <PhotoImg key={i} src={src} alt={`사진 ${i + 1}`} style={{ width: 120, height: 120, objectFit: "cover", borderRadius: 10, border: `1px solid ${accent}44` }} />)}
            </div>
          ) : null
        )
      ) : null}
    </div>
  );
  return (
    <div>
      <div style={{ fontSize: 12.5, color: MUTE, marginBottom: 16, lineHeight: 1.6, background: "#FFF9FA", borderRadius: 10, padding: "10px 12px" }}>
        {/* 소개 문장: 담백하게 (원장 결정 2026-12-08) */}
        {school ? "학교" : "센터"}에서 세운 행동지원 계획 가운데 집에서 함께해 주시면 좋은 내용을 정리했습니다.
      </div>
      {topBox && (
        <div style={{ border: "2px solid #E7A3B4", borderRadius: 12, padding: "12px 14px", background: "#FFF6F8", marginBottom: 16, fontSize: 13.5, lineHeight: 1.7 }}>
          {topBox.beh && <div><b style={{ color: "#B24E68" }}>{nm}{K(nm, "이", "가")} 보이는 행동</b> · {topBox.beh}</div>}
          <div style={{ marginTop: topBox.beh ? 8 : 0 }}><b style={{ color: "#B24E68" }}>집에서 이것만은 꼭</b></div>
          <ol style={{ margin: "6px 0 0 20px", padding: 0 }}>{topBox.lines.map((t, i) => <li key={i}>{t}</li>)}</ol>
        </div>
      )}
      {/* 칸 묶음은 부품이 아니라 함수로 불러 씀: 글자를 칠 때마다 입력칸이 새로 그려져 닫히던 문제 방지 */}
      {Block({ title: `${nm}${K(nm, "은", "는")} 왜 이런 행동을 할까요?`, desc: content.why, bg: "#FFF0F3", accent: PKD })}
      {Block({ title: "미리 예방해요", items: content.prevent, bg: "#F0F7F1", accent: "#5C9A72", secKey: "prevent" })}
      {Block({ title: "다른 행동을 가르쳐요", items: content.teach, bg: "#EEF3FB", accent: "#5B7BB5", secKey: "teach" })}
      {Block({ title: "이렇게 반응해 주세요", items: content.respond, bg: "#FFF6EC", accent: "#C99A4B", secKey: "respond" })}
      {/* 안전 안내: 고정 문구 (편집·AI 대상 아님) */}
      <div style={{ marginBottom: 18 }}>
        <div style={{ fontWeight: 800, fontSize: 15, color: "#C4557A", marginBottom: 10 }}>안전을 위해</div>
        {editing && <div style={{ fontSize: 11.5, color: MUTE, marginBottom: 8 }}>이 칸은 고정 문구라 고칠 수 없어요.</div>}
        <div style={{ display: "grid", gap: 8 }}>
          {parentSafetyFor(school ? "school" : "center", flags).map((t, i) => (
            <div key={i} style={{ display: "flex", gap: 10, fontSize: 13.5, lineHeight: 1.7, background: "#FFF0F3", borderRadius: 12, padding: "12px 14px" }}>
              <span style={{ flexShrink: 0, color: "#C4557A", fontWeight: 800 }}>{i + 1}</span>
              <span>{t}</span>
            </div>
          ))}
        </div>
      </div>
      {(() => {
        const cards = editing ? (draftVisualCards || []) : (visualCards || []);
        if (!cards.length && !editing) return null;
        return (
          <div style={{ marginTop: 22, paddingTop: 18, borderTop: `1px dashed ${PKL}` }}>
            <div style={{ fontWeight: 800, fontSize: 15, color: PKD, marginBottom: 4 }}>집에서 함께 쓰는 자료</div>
            <div style={{ fontSize: 12, color: MUTE, marginBottom: 14 }}>
              {editing ? "필요없는 카드는 × 버튼으로 뺄 수 있어요." : flags && flags.teen ? "아래 카드를 출력해서 자녀와 쓰는 방법을 함께 정해 보세요." : "아래 카드를 출력해서 아이와 함께 사용해 보세요."}
            </div>
            {cards.map((card, i) => (
              editing
                ? <EditableVisualCard key={i} card={card} cardIndex={i} onRemove={onRemoveCard} onSlotPhoto={onSlotPhoto} />
                : <VisualCard key={i} card={card} note="parent" />
            ))}
            {editing && <CardPicker onAdd={onAddCard} />}
          </div>
        );
      })()}
    </div>
  );
}

// 사진 선택 버튼 (파일 input 래퍼)
function PhotoPickBtn({ accent, onPick }) {
  const ref = React.useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" multiple style={{ display: "none" }}
        onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
      <button onClick={() => ref.current && ref.current.click()}
        style={{ fontSize: 12, color: accent, background: "#fff", border: `1px dashed ${accent}`, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontWeight: 700 }}>📷 사진 추가</button>
    </>
  );
}

// AI 맞춤 추가 항목 (보라색 🤖 표시)


// BIP → 복사용 텍스트
function bipToText(bip, c, agg) {
  const line = "-".repeat(30);
  const tierName = { primary: "1차 기능", secondary: "2차 기능", tertiary: "별도 기능" };
  const fn = (f) => (UNIFIED_FUNC_NAME[f] || f).split(" (")[0];
  const dts = docTiers(agg, bip);
  const tierLines = [...dts.map((t) => "  [" + tierName[t.tier] + "] " + fn(t.func)), ...(docTierNote(dts, bip) ? ["  " + docTierNote(dts, bip)] : [])];
  return [
    bip.setting === "school" ? "[ 개별 행동중재계획서 (PBIP) ]" : "[ 행동중재계획 (BIP) ]",
    "대상: " + c.name,
    ...childInfoRows(c).map(([k, v]) => k + ": " + v.replace(/\s*\n\s*/g, " / ")),
    line,
    "1. 행동의 기능 및 가설",
    "표적행동: " + targetLabel(c.target),
    ...tierLines,
    "주 기능: " + mainFuncLabel(bip, agg),
    bip.hypothesis,
    ...[bip._meaning != null ? bip._meaning : FUNC_MEANING(bip.func, c.name, c.target, bip.setting, !!(bip.flags && bip.flags.teen))].filter((m) => String(m || "").trim()),
    "",
    "2. 선행중재",
    ...bip.antecedent.map((t) => "  - " + t),
    "",
    "3. 대체행동중재",
    ...bip.replacement.map((t) => "  - " + t),
    "",
    "4. 후속결과중재",
    ...bip.consequence.map((t) => "  - " + t),
    "",
    "5. 위기 대처 및 안전",
    "[위기 상황일 때]",
    ...crisisSafetyFor(bip.setting, bip.flags).crisis.map((t) => "  - " + t),
    "[안전 수칙]",
    ...crisisSafetyFor(bip.setting, bip.flags).safety.map((t) => "  - " + t),
    "",
    "기록과 재검토 (인쇄 뒤 채움)",
    ...REVIEW_ROWS.map(([k, ex]) => "  - " + (k === "목표" ? `${k}: ${ex}` : `${k}: ________ ${ex}`.trim())),
    line,
    "© 검단ABA언어행동연구소 (민다혜)",
  ].join(String.fromCharCode(10));
}

// 전문가용 맨 끝 '기록과 재검토' 칸: 선생님이 채우는 빈칸 (원장 승인 2026-12-09)
const REVIEW_ROWS = [["기록 방법", "(예: ABC 기록, 하루 횟수)"], ["목표", "표적행동 ________ 이하 / 대체행동 ________ 이상"], ["재검토 시기", "(예: 4주 뒤)"], ["담당", ""]];

// ── 케이스 추가 폼 ──────────────────────────────
const TONG_TAG = { fontSize: 11.5, color: "#4A6A9E", background: "#EEF3FB", borderRadius: 6, padding: "4px 8px", marginTop: -6, marginBottom: 10, lineHeight: 1.5 };
function AddForm({ isPbs, onAdd, initial, prefill, onCancel }) {
  // initial이 있으면 '정보 수정' (같은 입력창을 그대로 씀), prefill은 통합본에서 넘어온 새 케이스
  const ini = initial || prefill || {};
  const [name, setName] = useState(ini.name || "");
  const [birth, setBirth] = useState(ini.birth || "");
  const [age, setAge] = useState(isPbs ? (ini.age || "") : "");
  // 통합본에서 연 새 케이스: 통합본 보고서의 도전적 행동이 1개면 목표행동에 바로, 여러 개면 눌러서 고르게
  const fromTong = !initial && prefill ? prefill : null;
  const tongBeh = fromTong && Array.isArray(fromTong.behaviors) ? fromTong.behaviors.filter(Boolean) : [];
  const [target, setTarget] = useState(ini.target || (tongBeh.length === 1 ? tongBeh[0] : ""));
  const [school, setSchool] = useState(ini.school || "");
  const [likes, setLikes] = useState(ini.likes || (fromTong && fromTong.surveyLikes) || "");        // 좋아하는 것(강화제)
  // 강화제 설문은 화면이 뜬 뒤에 도착할 수 있어서, 아직 비어 있고 손대지 않았으면 그때 채운다
  const likesTouched = React.useRef(false);
  useEffect(() => {
    if (fromTong && fromTong.surveyLikes && !likesTouched.current && !likes) setLikes(fromTong.surveyLikes);
  }, [fromTong && fromTong.surveyLikes]);
  const [comm, setComm] = useState(ini.comm || "");           // 의사소통 수준
  const [commMode, setCommMode] = useState(ini.commMode || "");   // 주로 쓰는 의사소통: 말 / 그림·카드 / 몸짓
  const [classType, setClassType] = useState(ini.classType || ""); // 학교: 통합 / 특수
  const [behaviorDetail, setBehaviorDetail] = useState(ini.behaviorDetail || ""); // 행동의 구체적 모습
  const [triggers, setTriggers] = useState(ini.triggers || "");   // 심해지는·진정되는 상황
  const [nameErr, setNameErr] = useState("");

  // 생년월일 → 만 나이(년/개월) 자동 계산
  const autoAge = React.useMemo(() => {
    if (!birth) return "";
    const b = new Date(birth);
    if (isNaN(b.getTime())) return "";
    const now = new Date();
    let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
    if (now.getDate() < b.getDate()) months -= 1;
    if (months < 0) return "";
    const y = Math.floor(months / 12), m = months % 12;
    return m > 0 ? `${y}세 ${m}개월` : `${y}세`;
  }, [birth]);

  const submit = () => {
    if (!name.trim()) { setNameErr("아동 이름을 입력해 주세요."); return; }
    setNameErr("");
    // 센터: 생년월일 기반 자동 나이 / PBS: 입력한 학년(없으면 자동 나이)
    let ageValue = isPbs ? (age.trim() || autoAge) : autoAge;
    if (initial && !isPbs && !ageValue && !birth) ageValue = ini.age || ""; // 수정 때 생년월일이 없으면 원래 나이 유지
    onAdd({ name: name.trim(), birth, age: ageValue, target: target.trim(), likes: likes.trim(), comm: comm.trim(), commMode, behaviorDetail: behaviorDetail.trim(), triggers: triggers.trim(), ...(isPbs ? { school: school.trim(), classType } : {}), ...(!initial && prefill && prefill.abaChildId ? { abaChildId: String(prefill.abaChildId) } : {}) });
  };

  return (
    <div style={{ background: "#fff", borderRadius: 16, padding: 20, marginBottom: 16, boxShadow: "0 4px 20px rgba(212,114,138,0.1)", border: `1.5px solid ${PKL}` }}>
      <div style={{ fontWeight: 700, marginBottom: prefill && !initial ? 6 : 14, color: PKD }}>{initial ? "케이스 정보 수정" : "새 케이스 추가"}</div>
      {prefill && !initial && (
        <div style={{ fontSize: 12, color: "#4A6A9E", background: "#EEF3FB", borderRadius: 8, padding: "8px 10px", marginBottom: 12, lineHeight: 1.6 }}>
          🔗 통합본{prefill.name ? ` '${prefill.name}'` : ""} 기록에서 열었습니다. 저장하면 이 케이스가 통합본 아이와 연결되어, 다음부터는 통합본에서 바로 이 케이스가 열립니다.
        </div>
      )}
      <Field label="아동 이름" value={name} onChange={(v) => { setName(v); if (nameErr) setNameErr(""); }} placeholder="예: 김○○" />
      {nameErr && <div style={{ color: "#D85A5A", fontSize: 12, marginTop: -6, marginBottom: 10 }}>{nameErr}</div>}
      <Field label="생년월일" value={birth} onChange={setBirth} type="date" />
      {isPbs && <Field label="학년" value={age} onChange={setAge} placeholder="예: 고1" />}
      {isPbs && <Field label="학교" value={school} onChange={setSchool} placeholder="예: 인천영종고" />}
      {isPbs && <ChipPick label="학급" value={classType} onChange={setClassType} options={["통합", "특수"]} suffix=" 학급" />}
      <ChipPick label="주로 쓰는 의사소통" value={commMode} onChange={setCommMode} options={["말", "그림·카드", "몸짓"]} hint="↳ 고르면 문서의 '요청하기' 문장과 카드가 여기에 맞춰집니다. (예: '말'이면 그림카드 교환 카드는 빠짐)" />
      <Field label="목표행동" value={target} onChange={setTarget} placeholder="예: 수업 중 자리 이탈" />
      <div style={{ fontSize: 11.5, color: "#8A7A80", marginTop: -6, marginBottom: 10, lineHeight: 1.6 }}>↳ 누구에게·어디에 하는지 함께 적어 주세요. 예: 친구 머리카락 잡아당기기, 자기 머리 때리기, 선생님에게 침 뱉기</div>
      {tongBeh.length === 1 && target === tongBeh[0] && <div style={TONG_TAG}>↳ 통합본 보고서의 도전적 행동에서 가져왔어요. 맞는지 확인해 주세요.</div>}
      {tongBeh.length > 1 && (
        <div style={{ ...TONG_TAG, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>↳ 통합본 보고서의 도전적 행동: {tongBeh.map((b) => (
          <button key={b} type="button" onClick={() => setTarget(b)} style={{ border: "1px solid #C9DAF0", background: target === b ? "#5B7FB0" : "#fff", color: target === b ? "#fff" : "#3E5F8A", borderRadius: 14, padding: "3px 10px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>{b}</button>
        ))} <span style={{ color: MUTE }}>눌러서 넣기</span></div>
      )}

      <div style={{ marginTop: 6, marginBottom: 4, padding: "10px 12px", background: "#FBF8FE", border: "1px dashed #D9C9F0", borderRadius: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#8A6FB0", marginBottom: 2 }}>아이 정보 (선택)</div>
        <div style={{ fontSize: 11, color: MUTE, lineHeight: 1.5, marginBottom: 10 }}>채운 칸은 전문가용 BIP 위쪽 대상 정보 표에 그대로 들어갑니다(화면·PDF·복사, 부모님용에는 들어가지 않음). 비워 둬도 됩니다.</div>
        <Field label="좋아하는 것 (강화제)" value={likes} onChange={(v) => { likesTouched.current = true; setLikes(v); }} placeholder="예: 자동차 장난감, 유튜브, 젤리, 안아주기" />
        {fromTong && fromTong.surveyLikes && likes === fromTong.surveyLikes && <div style={TONG_TAG}>↳ 학부모 강화제 설문{fromTong.surveyDate ? `(${fromTong.surveyDate})` : ""} '가장 좋아하는 것' 순서대로 가져왔어요.</div>}
        {fromTong && fromTong.surveyWarn && <div style={{ ...TONG_TAG, color: "#B45309", background: "#FFF7E8" }}>⚠ 설문 안전 확인: {fromTong.surveyWarn}</div>}
        <Field label="의사소통 수준" value={comm} onChange={setComm} placeholder="예: 2~3단어 구어 / 그림카드 사용 / 무발화" />
        <Field label="행동의 구체적 모습" value={behaviorDetail} onChange={setBehaviorDetail} placeholder="예: 10분쯤 앉아있다 일어나 커튼을 만지작거림" />
        <Field label="심해지는 · 진정되는 상황" value={triggers} onChange={setTriggers} placeholder="예: 조용한 시간에 심해짐 / 안아주면 진정됨" />
      </div>

      {initial && (
        <div style={{ fontSize: 11.5, color: MUTE, lineHeight: 1.6, marginTop: 8 }}>
          ※ 이미 보낸 외부 작성 링크에는 보낼 때의 이름·목표행동이 그대로 보입니다. 바뀐 내용으로 받으려면 링크를 새로 만들어 보내시면 됩니다.
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
        {onCancel && <button onClick={onCancel} style={{ ...btnGhost, flex: 1 }}>취소</button>}
        <button onClick={submit} style={{ ...btnPrimary, flex: 2, width: onCancel ? undefined : "100%" }}>{initial ? "수정 내용 저장" : "추가하기"}</button>
      </div>
    </div>
  );
}

// ── 확인 모달 (브라우저 confirm 대체) ───────────
function ConfirmModal({ title, message, confirmLabel = "확인", onConfirm, onCancel }) {
  return (
    <div onClick={onCancel} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 20 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "#fff", borderRadius: 18, padding: 24, maxWidth: 340, width: "100%", boxShadow: "0 20px 60px rgba(0,0,0,0.25)" }}>
        <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13.5, color: MUTE, lineHeight: 1.6, marginBottom: 20 }}>{message}</div>
        <div style={{ display: "flex", gap: 10 }}>
          <button onClick={onCancel} style={{ ...btnGhost, flex: 1 }}>취소</button>
          <button onClick={onConfirm} style={{ flex: 1, padding: "10px 16px", borderRadius: 10, border: "none", cursor: "pointer", background: "#D85A5A", color: "#fff", fontWeight: 700, fontSize: 14 }}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}

// ── 푸터 (저작권) ───────────────────────────────
function Footer() {
  return (
    <div style={{ textAlign: "center", padding: "18px 16px 24px", fontSize: 11, color: MUTE, borderTop: `1px solid ${PKL}`, background: "#fff" }}>
      {COPYRIGHT}
    </div>
  );
}

// ── 공통 UI 조각 ────────────────────────────────
const inputStyle = { width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 9, border: `1.5px solid ${PKL}`, fontSize: 14, outline: "none", background: "#FFFBFB" };

// 문서 정보 행 (라벨-값)
function InfoRow({ label, value, last }) {
  return (
    <div style={{ display: "flex", borderBottom: last ? "none" : `1px solid ${PKL}`, fontSize: 12.5 }}>
      <div style={{ flexShrink: 0, width: 68, padding: "8px 10px", background: "#FFF9FA", color: MUTE, fontWeight: 600 }}>{label}</div>
      <div style={{ flex: 1, padding: "8px 12px", color: INK }}>{value}</div>
    </div>
  );
}

// 하나만 고르는 칩 (다시 누르면 선택 해제)
function ChipPick({ label, value, onChange, options, suffix = "", hint = "" }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: "#7A5A66", marginBottom: 6 }}>{label}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {options.map((o) => (
          <button key={o} type="button" onClick={() => onChange(value === o ? "" : o)}
            style={{ border: `1px solid ${value === o ? "#D4728A" : "#E7A3B4"}`, background: value === o ? "#D4728A" : "#fff", color: value === o ? "#fff" : "#B24E68", borderRadius: 14, padding: "4px 14px", fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
            {o}{suffix}
          </button>
        ))}
      </div>
      {hint && <div style={{ fontSize: 11.5, color: "#8A7A80", marginTop: 5, lineHeight: 1.6 }}>{hint}</div>}
    </div>
  );
}

function Field({ label, value, onChange, placeholder, type = "text", onEnter, autoComplete }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 12, color: MUTE, marginBottom: 5, fontWeight: 600 }}>{label}</div>
      <input type={type} value={value} placeholder={placeholder}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && onEnter) onEnter(); }}
        style={inputStyle}
        onFocus={(e) => (e.target.style.borderColor = PK)}
        onBlur={(e) => (e.target.style.borderColor = PKL)}
      />
    </div>
  );
}

function TabBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick} style={{
      flex: 1, padding: "12px 8px", borderRadius: 12, border: "none", cursor: "pointer",
      fontWeight: 700, fontSize: 14, transition: "all .15s",
      background: active ? PK : "#fff", color: active ? "#fff" : MUTE,
      boxShadow: active ? "0 4px 14px rgba(245,160,177,0.4)" : "0 1px 4px rgba(0,0,0,0.04)",
    }}>{children}</button>
  );
}

function Badge({ children }) {
  return <span style={{ display: "inline-block", minWidth: 18, padding: "1px 6px", borderRadius: 10, fontSize: 11, background: "rgba(255,255,255,0.3)", marginLeft: 4 }}>{children}</span>;
}

const btnPrimary = { padding: "10px 16px", borderRadius: 10, border: "none", cursor: "pointer", background: PK, color: "#fff", fontWeight: 700, fontSize: 14, boxShadow: "0 4px 12px rgba(245,160,177,0.35)" };

const btnGhost = { padding: "10px 16px", borderRadius: 10, border: `1.5px solid ${PK}`, cursor: "pointer", background: "#fff", color: PKD, fontWeight: 700, fontSize: 14 };

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ── 사진 따로 보관 (Supabase Storage, 비공개 보관함 bip-photos) ──────────
// 사진은 자료 덩어리(cases)에 넣지 않고 보관함에 올린 뒤 "sb:경로"만 저장한다 → 저장할 때 글만 올라가 가볍다.
// 보관함이 아직 없거나 올리기에 실패하면 예전처럼 사진을 자료 안에 넣는다(사진이 사라지지 않게).
const PHOTO_BUCKET = "bip-photos";
const photoUrlCache = new Map(); // 경로 → { url, exp }
const photoListeners = new Set();
function isPhotoRef(s) { return typeof s === "string" && s.startsWith("sb:"); }
function sessionUserId() {
  try { const s = JSON.parse(sessionStorage.getItem(AUTH_SESSION_KEY) || "null"); return s?.user?.id || null; } catch (e) { return null; }
}
// 보관함에 올릴 때는 고화질 그대로, 올리기에 실패해 자료 안에 넣어야 할 때만 작게 줄인다
async function shrinkForFallback(dataUrl) {
  try { return await compressImage(await (await fetch(dataUrl)).blob(), 800, 0.72); } catch (e) { return dataUrl; }
}
async function storeBipPhoto(dataUrl) {
  const fallback = () => shrinkForFallback(dataUrl);
  try {
    const token = await getValidAccessToken();
    let uid = sessionUserId();
    if (!uid) { const u = await getCurrentUser(); uid = u?.id || null; }
    if (!token || !uid) return await fallback();
    const blob = await (await fetch(dataUrl)).blob();
    const path = `${uid}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
    const r = await fetchWithTimeout(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}/${path}`, {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "image/jpeg", "x-upsert": "false" },
      body: blob,
    }, 30000);
    if (!r.ok) return await fallback();
    photoUrlCache.set(path, { url: dataUrl, exp: Date.now() + 50 * 60 * 1000 }); // 방금 올린 사진은 바로 보이게
    return "sb:" + path;
  } catch (e) { return await fallback(); }
}
// 화면·인쇄 전에 "sb:" 사진들의 임시 주소(1시간)를 한 번에 받아 둔다
const photoInFlight = new Set();
async function resolvePhotoRefs(refs) {
  const now = Date.now();
  const paths = [...new Set((refs || []).filter(isPhotoRef).map((r) => r.slice(3)))].filter((p) => {
    const c = photoUrlCache.get(p); return (!c || c.exp < now + 60 * 1000) && !photoInFlight.has(p);
  });
  if (!paths.length) return;
  paths.forEach((p) => photoInFlight.add(p));
  try {
    const token = await getValidAccessToken();
    if (!token) return;
    const r = await fetchWithTimeout(`${SUPABASE_URL}/storage/v1/object/sign/${PHOTO_BUCKET}`, {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 3600, paths }),
    }, 20000);
    if (!r.ok) return;
    const rows = await r.json();
    (rows || []).forEach((row) => {
      if (row && row.path && row.signedURL) photoUrlCache.set(row.path, { url: `${SUPABASE_URL}/storage/v1${row.signedURL}`, exp: now + 55 * 60 * 1000 });
    });
    photoListeners.forEach((fn) => { try { fn(); } catch (e) {} });
  } catch (e) { /* 인터넷 문제: 사진 자리만 비어 보임 */ }
  finally { paths.forEach((p) => photoInFlight.delete(p)); }
}
// 화면의 사진 칸들이 요청한 것을 잠깐 모았다가 한 번에 받는다
const photoPending = new Set();
let photoFlushTimer = null;
function requestPhotoUrl(ref) {
  photoPending.add(ref);
  if (photoFlushTimer) return;
  photoFlushTimer = setTimeout(() => {
    const refs = [...photoPending]; photoPending.clear(); photoFlushTimer = null;
    resolvePhotoRefs(refs);
  }, 40);
}
function photoSrc(ref) {
  if (!isPhotoRef(ref)) return ref || "";
  const c = photoUrlCache.get(ref.slice(3));
  if (!c) return "";
  if (c.exp < Date.now()) { photoUrlCache.delete(ref.slice(3)); return ""; } // 끝난 주소는 버리고 새로 받게
  return c.url;
}
// 화면용 사진: "sb:" 경로면 임시 주소를 받아 와 보여 준다
function PhotoImg({ src, alt = "", style }) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!isPhotoRef(src)) return;
    const fn = () => force((x) => x + 1);
    photoListeners.add(fn);
    if (!photoSrc(src)) requestPhotoUrl(src);
    // 화면을 오래 켜 두어 주소가 끝나면 다시 받는다
    const t = setInterval(() => { if (!photoSrc(src)) { requestPhotoUrl(src); fn(); } }, 60 * 1000);
    return () => { photoListeners.delete(fn); clearInterval(t); };
  }, [src]);
  const url = photoSrc(src);
  return url ? <img src={url} alt={alt} style={style} /> : <div style={{ ...style, background: "#F3EEF0" }} />;
}
// ── 사진 보관함 정리 (원장님 계정 전용, 원장님 보관함만) ──────────
// 어느 케이스에도 쓰이지 않는 사진만 찾는다. 최근 7일 안에 올린 사진은 쓰는 중일 수 있어 빼고,
// 자료를 하나라도 못 읽으면 지우지 않고 멈춘다(잘못 지우면 되살릴 수 없으므로).
const PHOTO_KEEP_DAYS = 7;
const cleanupErr = (step, status) => Object.assign(new Error(step), { step, status });
async function listMyBipPhotos(uid) {
  const token = await getValidAccessToken();
  if (!token || !uid) throw cleanupErr("로그인", "");
  const out = [];
  for (let offset = 0, i = 0; i < 50; i++, offset += 1000) {
    const r = await fetchWithTimeout(`${SUPABASE_URL}/storage/v1/object/list/${PHOTO_BUCKET}`, {
      method: "POST",
      headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefix: uid, limit: 1000, offset, sortBy: { column: "name", order: "asc" } }),
    }, 20000);
    if (!r.ok) throw cleanupErr("보관함 목록", r.status);
    const rows = await r.json();
    if (!Array.isArray(rows)) throw cleanupErr("보관함 목록", "형식");
    rows.forEach((f) => {
      if (f && f.id && f.name) out.push({ path: `${uid}/${f.name}`, size: Number(f.metadata && f.metadata.size) || 0, created: Date.parse(f.created_at || f.updated_at || "") || 0 });
    });
    if (rows.length < 1000) break;
  }
  return out;
}
function addPhotoRefsFrom(set, v) {
  try {
    const str = typeof v === "string" ? v : JSON.stringify(v == null ? null : v);
    const re = /sb:([A-Za-z0-9_\-./]+)/g;
    let m;
    while ((m = re.exec(str || ""))) set.add(m[1]);
  } catch (e) { throw new Error("scan"); }
}
// 쓰이는 사진: 지금 화면의 자료 + 서버의 내 자료 + 모든 선생님 자료 (원장님이 선생님 케이스에 넣은 사진도 원장님 보관함에 있음)
async function collectUsedPhotoRefs(uid, memCases) {
  const used = new Set();
  const skipped = [];
  addPhotoRefsFrom(used, memCases);
  const own = await casesLoad(uid);
  if (!own || !own.ok) throw cleanupErr("내 BIP 자료", "");
  addPhotoRefsFrom(used, own.list);
  const headers = await authHeaders();
  const r = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/rpc/admin_list_users`, { method: "POST", headers, body: "{}" }, 20000);
  if (!r.ok) throw cleanupErr("선생님 목록", r.status);
  const users = await r.json();
  if (!Array.isArray(users)) throw cleanupErr("선생님 목록", "형식");
  for (const t of users) {
    if (!t || !t.user_id || t.user_id === uid) continue;
    const who = t.display_name || t.email || "선생님";
    // 한 번 실패하면 한 번 더 받아 본다
    let r2 = null;
    for (let tryN = 0; tryN < 2; tryN++) {
      try { r2 = await fetchWithTimeout(`${SUPABASE_URL}/rest/v1/rpc/admin_get_user_data_bip`, { method: "POST", headers, body: JSON.stringify({ target_user_id: t.user_id }) }, 20000); }
      catch (e) { r2 = null; }
      if (r2 && (r2.ok || (r2.status >= 400 && r2.status < 500))) break;
    }
    // 4xx(계정 자체를 읽을 수 없음)는 BIP 화면에서도 늘 못 읽는 계정이라, 원장님이 그 케이스에 사진을 넣었을 수 없음 → 건너뜀.
    //   인터넷 문제·서버 오류(응답 없음·5xx)는 잠깐 못 읽은 것일 수 있으니 멈춘다.
    if (r2 && !r2.ok && r2.status >= 400 && r2.status < 500) { skipped.push(who); continue; }
    if (!r2 || !r2.ok) throw cleanupErr(`선생님 자료(${who})`, r2 ? r2.status : "응답 없음");
    const rows = await r2.json();
    if (!Array.isArray(rows)) throw cleanupErr(`선생님 자료(${who})`, "형식");
    rows.forEach((row) => addPhotoRefsFrom(used, row && row.value));
  }
  return { used, skipped };
}
async function deleteBipPhotos(paths) {
  const token = await getValidAccessToken();
  if (!token) throw new Error("login");
  let n = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const chunk = paths.slice(i, i + 100);
    const r = await fetchWithTimeout(`${SUPABASE_URL}/storage/v1/object/${PHOTO_BUCKET}`, {
      method: "DELETE",
      headers: { "apikey": SUPABASE_ANON_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: chunk }),
    }, 30000);
    if (!r.ok) throw Object.assign(new Error("delete"), { done: n });
    const rows = await r.json().catch(() => []);
    n += Array.isArray(rows) ? rows.length : 0;
    chunk.forEach((pth) => photoUrlCache.delete(pth));
  }
  return n;
}
function fmtMB(bytes) { const mb = bytes / (1024 * 1024); return mb >= 0.1 ? `약 ${mb.toFixed(1)}MB` : "0.1MB 미만"; }
function PhotoCleanupModal({ uid, cases, busy, onClose }) {
  const [st, setSt] = useState({ phase: "checking" });
  useEffect(() => {
    let alive = true;
    (async () => {
      if (busy) { setSt({ phase: "error", msg: "저장 중이거나 저장하지 못한 내용이 있습니다. 저장이 끝난 뒤 다시 눌러 주세요." }); return; }
      try {
        const files = await listMyBipPhotos(uid);
        const { used, skipped } = await collectUsedPhotoRefs(uid, cases);
        const cut = Date.now() - PHOTO_KEEP_DAYS * 86400000;
        const orphans = files.filter((f) => !used.has(f.path) && f.created && f.created < cut);
        if (alive) setSt({ phase: orphans.length ? "found" : "none", total: files.length, orphans, skipped });
      } catch (e) {
        const where = e && e.step ? ` (멈춘 곳: ${e.step}${e.status !== "" && e.status != null ? " · " + e.status : ""})` : "";
        if (alive) setSt({ phase: "error", msg: "보관함이나 선생님 BIP 자료를 다 읽지 못해서, 잘못 지우지 않도록 멈췄습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요." + where });
      }
    })();
    return () => { alive = false; };
  }, []);
  const doDelete = async () => {
    const paths = st.orphans.map((f) => f.path);
    setSt((p) => ({ ...p, phase: "deleting" }));
    try {
      const n = await deleteBipPhotos(paths);
      setSt((p) => ({ ...p, phase: "done", deleted: n }));
    } catch (e) {
      setSt((p) => ({ ...p, phase: "error", msg: `지우는 중에 멈췄습니다${e && e.done ? ` (${e.done}장은 지웠습니다)` : ""}. 다시 눌러 남은 사진을 확인해 주세요.` }));
    }
  };
  const box = { background: "#fff", borderRadius: 16, padding: "20px 22px", maxWidth: 560, width: "100%", boxShadow: "0 20px 60px rgba(0,0,0,0.25)", maxHeight: "90vh", overflowY: "auto" };
  const sm = { fontSize: 13, color: "#6A5A5F", lineHeight: 1.7 };
  const orphans = st.orphans || [];
  const bytes = orphans.reduce((a, f) => a + (f.size || 0), 0);
  return (
    <div onClick={st.phase === "deleting" ? undefined : onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
      <div data-testid="photo-cleanup" onClick={(e) => e.stopPropagation()} style={box}>
        <div style={{ fontWeight: 800, fontSize: 16, color: PKD, marginBottom: 8 }}>🧹 사진 보관함 정리</div>
        {st.phase === "checking" && <div style={sm}>보관함과 케이스를 확인하는 중입니다…</div>}
        {st.phase === "error" && <div style={{ ...sm, color: "#B45309" }}>{st.msg}</div>}
        {st.phase === "none" && <div style={sm}>정리할 사진이 없습니다. {st.total ? `보관함 사진 ${st.total}장은 모두 케이스에서 쓰이고 있거나 최근 ${PHOTO_KEEP_DAYS}일 안에 올린 사진입니다.` : "보관함에 사진이 없습니다."}</div>}
        {(st.phase === "found" || st.phase === "deleting") && (
          <>
            <div style={sm}>원장님 보관함 사진 <b>{st.total}장</b> 중 <b>{orphans.length}장</b>({fmtMB(bytes)})이 어느 케이스에도 쓰이지 않습니다.<br />케이스를 지웠거나, 편집에서 뺐거나, '원래대로'를 눌러 남은 사진입니다.</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(72px, 1fr))", gap: 6, margin: "12px 0" }}>
              {orphans.slice(0, 24).map((f) => <PhotoImg key={f.path} src={"sb:" + f.path} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8 }} />)}
            </div>
            {orphans.length > 24 && <div style={{ ...sm, fontSize: 12, marginTop: -6 }}>외 {orphans.length - 24}장</div>}
            <div style={{ ...sm, fontSize: 12, color: MUTE }}>※ 최근 {PHOTO_KEEP_DAYS}일 안에 올린 사진은 아직 쓰는 중일 수 있어서 빼고 셌습니다.<br />※ 선생님 케이스에 들어간 사진도 '쓰는 사진'으로 봅니다.
              {st.skipped && st.skipped.length > 0 && <><br />※ 자료를 읽을 수 없는 계정({st.skipped.join(", ")})은 확인에서 뺐습니다. BIP 화면에서도 열리지 않는 계정입니다.</>}</div>
            <div style={{ background: "#FFF7E8", color: "#B45309", borderRadius: 8, padding: "8px 10px", fontSize: 12.5, margin: "10px 0" }}>⚠ 지운 사진은 되살릴 수 없습니다.</div>
          </>
        )}
        {st.phase === "done" && <div style={sm}>{st.deleted}장을 지웠습니다.</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
          <button onClick={onClose} disabled={st.phase === "deleting"} style={{ ...btnGhost, flex: 1, opacity: st.phase === "deleting" ? 0.5 : 1 }}>닫기</button>
          {(st.phase === "found" || st.phase === "deleting") && (
            <button onClick={doDelete} disabled={st.phase === "deleting"} style={{ flex: 2, padding: "10px 16px", borderRadius: 10, border: "none", cursor: "pointer", background: "#D85A5A", color: "#fff", fontWeight: 700, fontSize: 14, opacity: st.phase === "deleting" ? 0.6 : 1 }}>{st.phase === "deleting" ? "지우는 중…" : `${orphans.length}장 지우기`}</button>
          )}
        </div>
      </div>
    </div>
  );
}

// 문서에 들어간 사진 경로를 모두 모은다 (인쇄 전 미리 받기용)
function collectPhotoRefs(...groups) {
  const out = [];
  const walk = (v) => {
    if (!v) return;
    if (typeof v === "string") { if (isPhotoRef(v)) out.push(v); return; }
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v === "object") Object.values(v).forEach(walk);
  };
  groups.forEach(walk);
  return out;
}

// 이미지 파일 → 리사이즈(가로 최대 maxW) + JPEG 압축 → base64 dataURL
function compressImage(file, maxW = 800, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) { reject(new Error("이미지 파일이 아닙니다.")); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); // 투명 png 대비 흰 배경
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => reject(new Error("이미지를 불러오지 못했습니다."));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
}

// "2026-07-08" → "2026. 7. 8." (빈값이면 빈 문자열)
function isoToKr(iso) {
  if (!iso) return "";
  const m = String(iso).split("-");
  if (m.length !== 3) return iso;
  return `${Number(m[0])}. ${Number(m[1])}. ${Number(m[2])}.`;
}

// 복사: 성공했는지 실제로 확인 (아이패드·카카오톡 안 브라우저에서 막히는 경우 대비)
async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext !== false) { await navigator.clipboard.writeText(text); return true; }
  } catch (e) {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.fontSize = "16px";
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
    const ok = document.execCommand && document.execCommand("copy");
    document.body.removeChild(ta);
    return !!ok;
  } catch (e) { return false; }
}

// 링크 복사·공유 버튼 묶음 (외부 작성 링크 두 곳에서 같이 씀)
function LinkCopyRow({ url, title }) {
  const [state, setState] = useState(""); // "" | ok | fail
  const copy = async () => {
    const ok = await copyToClipboard(url);
    setState(ok ? "ok" : "fail");
    if (ok) setTimeout(() => setState(""), 1800);
  };
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const share = async () => { try { await navigator.share({ title: title || "작성 링크", url }); } catch (e) {} };
  return (
    <>
      <div style={{ display: "flex", gap: 6 }}>
        <input readOnly value={url} style={{ ...inputStyle, fontSize: 16, color: MUTE }} onFocus={(e) => e.target.select()} />
        <button onClick={copy} style={{ ...btnPrimary, flexShrink: 0, padding: "8px 12px", fontSize: 12 }}>{state === "ok" ? "복사됨 ✓" : "복사"}</button>
        {canShare && <button onClick={share} style={{ ...btnGhost, flexShrink: 0, padding: "8px 12px", fontSize: 12 }}>보내기</button>}
      </div>
      {state === "fail" && (
        <div style={{ fontSize: 11.5, color: "#D85A5A", marginTop: 6, lineHeight: 1.5 }}>
          자동 복사가 되지 않았습니다. 위 주소 칸을 길게 눌러 복사하시거나{canShare ? " '보내기'로 카카오톡에 바로 보내시면" : " 직접 선택해 복사하시면"} 됩니다.
        </div>
      )}
    </>
  );
}

// ★ 통합본 연결 (원장님·BIP를 켜 준 선생님, 2026-12)
//  통합본 '이 아이 자료' 줄의 BIP 버튼 → 주소에 아이 번호(?aba_child=), 이름·생년월일은 같은 사이트 저장칸에 잠깐 맡겨 둠.
//  BIP는 그 번호로 로그인한 사람의 케이스를 찾아 열고, 없으면 이름·생년월일이 채워진 새 케이스 화면을 띄운다.
const BIP_HANDOFF_KEY = "aba-bip-handoff";
function readAbaLink() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const cid = params.get("aba_child");
    if (!cid) return null;
    let name = "", birth = "", behaviors = [];
    try {
      const h = JSON.parse(localStorage.getItem(BIP_HANDOFF_KEY) || "null");
      if (h && String(h.cid) === String(cid) && Date.now() - (Number(h.ts) || 0) < 30 * 60 * 1000) {
        name = h.name || ""; birth = h.birth || "";
        // 통합본 보고서의 도전적 행동 이름 (새 케이스의 목표행동 칸 후보)
        if (Array.isArray(h.behaviors)) behaviors = h.behaviors.map((b) => String(b || "").trim().slice(0, 60)).filter(Boolean).slice(0, 10);
      }
    } catch (e) {}
    return { cid: String(cid), name, birth, behaviors };
  } catch (e) { return null; }
}
// 통합본에서 연 새 케이스: 학부모 강화제 설문(가장 최근 1건)에서 '가장 좋아하는 것' 순위와 안전 확인을 읽어 온다.
//   읽기만 하고, 실패하면 아무것도 채우지 않는다.
async function fetchSurveyPrefill(cid) {
  try {
    const headers = await authHeaders();
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rein_surveys?child_id=eq.${encodeURIComponent(cid)}&select=answers,submitted_at&order=submitted_at.desc&limit=1`, { headers });
    if (!r.ok) return null;
    const rows = await r.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || !row.answers || typeof row.answers !== "object") return null;
    const a = row.answers;
    const rank = a.rank && a.rank.v;
    const likes = (Array.isArray(rank) ? rank : rank ? [rank] : []).map((t) => String(t || "").trim()).filter(Boolean).slice(0, 5).join(", ");
    const warn = [];
    const yes = (q) => q && q.v === "있음";
    if (yes(a.allergy)) warn.push("알레르기·금지 음식: " + (String(a.allergy.detail || "").trim() || "(내용 없음)"));
    if (yes(a.choking)) warn.push("삼킴 위험·피할 것: " + (String(a.choking.detail || "").trim() || "(내용 없음)"));
    if (yes(a.avoid)) warn.push("수업에서 쓰지 말 것: " + (String(a.avoid.detail || "").trim() || "(내용 없음)"));
    const d = row.submitted_at ? new Date(row.submitted_at) : null;
    const date = d && !isNaN(d.getTime()) ? `${d.getFullYear() % 100}/${d.getMonth() + 1}/${d.getDate()}`.replace(/^\d+\//, "") : "";
    if (!likes && !warn.length) return null;
    return { surveyLikes: likes, surveyDate: date, surveyWarn: warn.join(" · ") };
  } catch (e) { return null; }
}

// 주소에서 아이 번호 지우기 (새로고침해도 같은 일이 반복되지 않게, 화면 위치 #… 는 그대로)
function clearAbaLinkFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    if (!params.has("aba_child")) return;
    params.delete("aba_child");
    const q = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (q ? "?" + q : "") + window.location.hash);
  } catch (e) {}
}
// 맡겨 둔 아이 정보 지우기 (선생님 계정이거나 30분이 지난 경우에도 기기에 남지 않게)
function clearBipHandoff(onlyIfOld) {
  try {
    if (onlyIfOld) {
      const h = JSON.parse(localStorage.getItem(BIP_HANDOFF_KEY) || "null");
      if (!h || Date.now() - (Number(h.ts) || 0) < 30 * 60 * 1000) return;
    }
    localStorage.removeItem(BIP_HANDOFF_KEY);
  } catch (e) {}
}

// 나이는 볼 때마다 생년월일로 다시 계산 (등록한 날 나이로 굳지 않게).
// PBS에서 학년을 직접 적은 경우(예: 고1)는 적은 그대로 둔다.
function ageOf(c) {
  if (!c) return "";
  const typed = (c.age || "").trim();
  const typedIsAge = !typed || /세/.test(typed);
  if (c.birth && (c.type !== "pbs" || typedIsAge)) {
    const b = new Date(c.birth);
    if (!isNaN(b.getTime())) {
      const now = new Date();
      let months = (now.getFullYear() - b.getFullYear()) * 12 + (now.getMonth() - b.getMonth());
      if (now.getDate() < b.getDate()) months -= 1;
      if (months >= 0) { const y = Math.floor(months / 12), m = months % 12; return m > 0 ? `${y}세 ${m}개월` : `${y}세`; }
    }
  }
  return typed;
}

function nowLocal() {
  const d = new Date();
  const mm = d.getMonth() + 1, dd = d.getDate();
  const hh = String(d.getHours()).padStart(2, "0"), mi = String(d.getMinutes()).padStart(2, "0");
  return `${mm}월 ${dd}일 ${hh}:${mi}`;
}
