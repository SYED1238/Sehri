import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(String(key), String(value));
    },
    removeItem(key) {
      store.delete(String(key));
    },
    clear() {
      store.clear();
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    get length() {
      return store.size;
    },
  };
}

const memLocalStorage = createMemoryStorage();
const memSessionStorage = createMemoryStorage();

globalThis.window = {
  localStorage: memLocalStorage,
  sessionStorage: memSessionStorage,
  location: { pathname: '/', search: '', hash: '', origin: 'http://localhost:5175' },
  dispatchEvent() {
    return true;
  },
  addEventListener() {},
  removeEventListener() {},
  CustomEvent: class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  },
};
globalThis.localStorage = memLocalStorage;
globalThis.sessionStorage = memSessionStorage;
globalThis.CustomEvent = globalThis.window.CustomEvent;

const dataService = await import('../src/services/dataService.js');
const authService = await import('../src/services/authService.js');

beforeEach(async () => {
  memLocalStorage.clear();
  memSessionStorage.clear();
  globalThis.window.location.pathname = '/';
  await dataService.resetDemoData();
});

describe('strict single-portal session isolation', () => {
  test('getPortalHomePath & getPortalDisplayName map every portal cleanly', () => {
    assert.equal(authService.getPortalHomePath('admin'), '/admin');
    assert.equal(authService.getPortalHomePath('rider'), '/rider');
    assert.equal(authService.getPortalHomePath('recipient'), '/');
    assert.equal(authService.getPortalHomePath(null), '/');
    assert.equal(authService.getPortalDisplayName('admin'), 'Admin Portal');
    assert.equal(authService.getPortalDisplayName('rider'), 'Rider Portal');
    assert.equal(authService.getPortalDisplayName('recipient'), 'Student Portal');
  });

  test('signing into Admin locks activePortal to admin, hides recipientSession, and blocks Student sign-in until sign out', async () => {
    const adminLogin = authService.signInAdmin('admin@markaz.org');
    assert.equal(adminLogin.ok, true);

    const state = authService.getAuthState();
    assert.equal(state.activePortal, 'admin');
    assert.equal(state.recipientSession, null);
    assert.equal(authService.getActiveAdminSession()?.email, 'admin@markaz.org');

    const blockedStudent = authService.signInWithGoogle({
      email: 'student@example.com',
      full_name: 'Student Test',
    });
    assert.equal(blockedStudent.ok, false);
    assert.match(blockedStudent.error, /sign out/i);

    await authService.signOutAdmin();
    const afterSignOut = authService.getAuthState();
    assert.equal(afterSignOut.activePortal, null);
    assert.equal(afterSignOut.adminSession, null);
    assert.equal(afterSignOut.recipientSession, null);

    const studentLogin = authService.signInWithGoogle({
      email: 'student@example.com',
      full_name: 'Student Test',
    });
    assert.equal(studentLogin.ok, true);
    assert.equal(authService.getAuthState().activePortal, 'recipient');
  });

  test('signing into Student blocks Admin sign-in until sign out and clears cleanly', async () => {
    const studentLogin = authService.signInWithGoogle({
      email: 'student@example.com',
      full_name: 'Student Test',
    });
    assert.equal(studentLogin.ok, true);
    assert.equal(authService.getAuthState().activePortal, 'recipient');
    assert.equal(authService.getActiveAdminSession(), null);

    const blockedAdmin = authService.signInAdmin('admin@markaz.org');
    assert.equal(blockedAdmin.ok, false);
    assert.match(blockedAdmin.error, /sign out/i);

    await authService.signOutRecipient();
    assert.equal(authService.getAuthState().activePortal, null);

    const adminLogin = authService.signInAdmin('admin@markaz.org');
    assert.equal(adminLogin.ok, true);
    assert.equal(authService.getAuthState().activePortal, 'admin');
  });

  test('stale dual-session storage never leaks recipientSession while activePortal is admin', () => {
    memLocalStorage.setItem(
      'markaz_sehri_auth_v1',
      JSON.stringify({
        activePortal: 'admin',
        adminSession: { email: 'admin@markaz.org', signedInAt: new Date().toISOString() },
        recipientSession: { email: 'student@example.com', provider: 'google_demo' },
      })
    );
    const state = authService.getAuthState();
    assert.equal(state.activePortal, 'admin');
    assert.equal(state.recipientSession, null);
    assert.equal(state.adminSession?.email, 'admin@markaz.org');
  });
});
