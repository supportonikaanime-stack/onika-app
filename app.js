let oaActivePlayer = null;

const OA_DEBUG_ENABLED = new URLSearchParams(location.search).get('oa-debug') === '1';
const oaDebugEvents = [];
let oaDebugPanel = null;
function oaDebug(event, details = {}) {
    if (!OA_DEBUG_ENABLED) return;
    const safe = {};
    for (const [key,value] of Object.entries(details || {})) {
        if (/token|authorization|password|email|user.?id/i.test(key)) continue;
        if (typeof value === 'string') safe[key]=value.slice(0,240);
        else if (typeof value === 'number' || typeof value === 'boolean' || value == null) safe[key]=value;
        else if (Array.isArray(value)) safe[key]=value.slice(0,20);
        else safe[key]='[object]';
    }
    oaDebugEvents.push({time:new Date().toLocaleTimeString(),event,details:safe});
    if (oaDebugEvents.length>150) oaDebugEvents.shift();
    if (!oaDebugPanel && document.body) {
        const panel=document.createElement('section');
        panel.id='oa-diagnostic-panel'; panel.setAttribute('role','dialog');
        panel.style.cssText='position:fixed;left:10px;right:10px;bottom:10px;top:auto;height:min(42dvh,360px);max-height:calc(100dvh - 20px);z-index:2147483647;display:flex;flex-direction:column;gap:6px;background:#101018;color:#f7f7ff;border:1px solid #7777ff;border-radius:12px;padding:9px;box-shadow:0 12px 40px #000d;font:11px/1.35 ui-monospace,monospace';
        const header=document.createElement('div'); header.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap';
        const title=document.createElement('strong'); title.textContent='Диагностика OnikaAnime';
        const actions=document.createElement('div'); actions.style.cssText='display:flex;gap:6px;flex-wrap:wrap';
        const makeButton=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.style.cssText='padding:5px 8px;border:1px solid #55557a;border-radius:8px;background:#292943;color:#fff;font:11px/1.2 system-ui,sans-serif';b.addEventListener('click',fn);return b;};
        const output=document.createElement('pre'); output.style.cssText='flex:1;min-height:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;padding:7px;background:#08080d;border-radius:8px;font:10px/1.35 ui-monospace,monospace';
        const render=()=>{output.textContent=oaDebugEvents.map(x=>x.time+'  '+x.event+(Object.keys(x.details).length?'\n'+JSON.stringify(x.details):'')).join('\n\n')||'Ожидание событий…';output.scrollTop=output.scrollHeight;};
        const copy=makeButton('Копировать отчёт',async()=>{const report=JSON.stringify({url:location.pathname,createdAt:new Date().toISOString(),events:oaDebugEvents},null,2);try{await navigator.clipboard.writeText(report);copy.textContent='Скопировано';}catch{output.textContent=report;output.focus();}});
        actions.append(copy,makeButton('Очистить',()=>{oaDebugEvents.length=0;render();}),makeButton('Скрыть',()=>panel.remove()));
        const hint=document.createElement('div');hint.textContent='Открой главную страницу и каталог, подожди загрузку карточек. Затем нажми «Копировать отчёт».';hint.style.cssText='color:#c7c7df;font:10px/1.3 system-ui,sans-serif';
        header.append(title,actions);panel.append(header,hint,output);document.body.append(panel);oaDebugPanel=panel;panel.oaRender=render;
    }
    oaDebugPanel?.oaRender?.();
}
if (OA_DEBUG_ENABLED) {
    window.addEventListener('error',e=>oaDebug('window_error',{message:e.message,source:e.filename?.split('/').pop(),line:e.lineno,column:e.colno}));
    window.addEventListener('unhandledrejection',e=>oaDebug('unhandled_rejection',{name:e.reason?.name,message:e.reason?.message||String(e.reason)}));
    document.addEventListener('DOMContentLoaded',()=>oaDebug('diagnostics_ready',{online:navigator.onLine,hasSupabase:Boolean(window.supabase)}));
    oaDebug('diagnostics_enabled',{online:navigator.onLine,hasSupabase:Boolean(window.supabase)});
}

// ==========================================
// 1. НАСТРОЙКА SUPABASE
// ==========================================
const SUPABASE_URL = 'https://wsaykqhojwfhpqzxptke.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndzYXlrcWhvandmaHBxenhwdGtlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI1MzAxMDgsImV4cCI6MjEwODEwNjEwOH0.6eHuhYt2CyVvIurt-TW3MgP4VE0kzv39vqVHwskodLk';

let supabaseClient = null;
try {
    if (window.supabase) supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
} catch (e) {
    console.error('Ошибка Supabase:', e);
}

let MY_ID = null, MY_PUBLIC_ID = null, MY_NAME = 'Гость', MY_PHOTO_URL = '';
let oaAuthReady = false;
let oaAuthReadyResolve;
let oaAuthReadyPromise = new Promise(resolve => { oaAuthReadyResolve = resolve; });
let oaPlayerOpenRequest = 0;
const OA_PUBLIC_USER_FIELDS = 'id,public_id,name,avatar_url,xp,coins,minutes_watched,episodes_watched,days_streak,unlocked_achievements,last_watched,active_banner,active_title,active_effect,active_badge,active_frame,created_at,updated_at';
let ACTIVE_BANNER_URL = '', ACTIVE_TITLE_DATA = null, ACTIVE_EFFECT_CSS = '', ACTIVE_BADGE_URL = '', ACTIVE_FRAME_URL = '';
let PENDING_VERIFY_EMAIL = '';
let currentFriendsTab = 'friends';

// Глобальные контроллеры для отмены запросов
const abortRegistry = new Map();
function makeAbort(key) {
    if (abortRegistry.has(key)) {
        try { abortRegistry.get(key).abort(); } catch {}
    }
    const ctrl = new AbortController();
    abortRegistry.set(key, ctrl);
    return ctrl;
}

function escapeHTML(str) {
    if (str == null) return '';
    return String(str).replace(/[&<>'"]/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[t] || t));
}

function safeUrl(url) {
    if (!url || typeof url !== 'string') return '';
    const isShikimoriRelative = url.startsWith('/') && !url.startsWith('//');
    try {
        // Normalize relative paths before inserting the result into HTML attributes.
        const u = new URL(url, isShikimoriRelative ? 'https://shikimori.io' : location.origin);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
        // Shikimori API may return image links with the retired .one hostname.
        if (u.hostname === 'shikimori.one' || u.hostname.endsWith('.shikimori.one')) {
            u.hostname = u.hostname.replace(/shikimori\.one$/, 'shikimori.io');
        }
        // Route public anime artwork through Cloudflare to avoid slow/blocked image origins.
        const imageHost = /(?:^|\.)shikimori\.(?:io|me)$|(?:^|\.)kitsu\.io$|(?:^|\.)anilist\.co$/i.test(u.hostname);
        if (imageHost && typeof BACKEND_URL === 'string' && BACKEND_URL) {
            return BACKEND_URL + '/api/image?url=' + encodeURIComponent(u.href);
        }
        return u.href;
    } catch { return ''; }
}

// Заглушка для битых/отсутствующих постеров
const PLACEHOLDER_POSTER = "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='300' fill='%23222'%3E%3Crect width='200' height='300'/%3E%3Ctext x='50%25' y='50%25' fill='%23666' font-family='sans-serif' font-size='14' text-anchor='middle'%3EНет фото%3C/text%3E%3C/svg%3E";

window._previewCache = {};
function cachePreviewItem(item) {
    const key = 'p_' + Math.random().toString(36).slice(2, 10);
    window._previewCache[key] = item;
    return key;
}

// Единая система компактных всплывающих уведомлений OnikaAnime.
const toastQueue = [];
let toastActive = false;
let toastTimer = null;
let toastExitTimer = null;

function showToast(message) {
    const msg = String(message ?? '').trim();
    if (!msg) return;
    if (toastActive) {
        // Не накапливаем длинную очередь одинаковых уведомлений.
        if (toastQueue[toastQueue.length - 1] !== msg) toastQueue.push(msg);
        if (toastQueue.length > 4) toastQueue.shift();
        return;
    }

    const lower = msg.toLocaleLowerCase('ru');
    let type = 'info';
    if (/ошиб|не удалось|неверн|не成功|недоступ|проблем/.test(lower)) type = 'error';
    else if (/удален|удалено|сохран|добавлен|успеш|готово|подтвержден|добро пожаловать|скопирован|обновлен|отправлен/.test(lower)) type = 'success';
    else if (/вниман|проверь|слишком|сначала|ожида|загрузка|обработк/.test(lower)) type = 'warning';

    const icons = {
        success: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7"/></svg>',
        error: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>',
        warning: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5m0 3h.01"/><path d="m10.3 3.9-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3.1l-8-14a2 2 0 0 0-3.4 0Z"/></svg>',
        info: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v5m0-9h.01"/><circle cx="12" cy="12" r="9"/></svg>'
    };

    const toast = document.createElement('div');
    toast.id = 'oa-global-toast';
    toast.className = 'oa-toast oa-toast--' + type;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
    toast.innerHTML = '<span class="oa-toast__icon">' + icons[type] + '</span><span class="oa-toast__message"></span><span class="oa-toast__progress" aria-hidden="true"></span>';
    toast.querySelector('.oa-toast__message').textContent = msg;
    document.body.appendChild(toast);
    toastActive = true;

    requestAnimationFrame(() => toast.classList.add('is-visible'));
    const dismiss = () => {
        if (!toast.isConnected) return;
        toast.classList.remove('is-visible');
        toast.classList.add('is-leaving');
        toastExitTimer = setTimeout(() => {
            toast.remove();
            toastActive = false;
            toastTimer = toastExitTimer = null;
            const next = toastQueue.shift();
            if (next) showToast(next);
        }, 260);
    };
    toastTimer = setTimeout(dismiss, 3000);
}

function hidePreloader() {
    const p = document.getElementById('app-preloader');
    if (p) { p.classList.add('hidden'); setTimeout(() => p.remove(), 700); }
}

// ==========================================
// 1.1 АВТОРИЗАЦИЯ
// ==========================================
const OA_AUTH_TURNSTILE_SITE_KEY = '0x4AAAAAAG96RCAN_PeAF4a0';
let oaAuthCaptchaWidgetId = null;
let oaAuthCaptchaToken = '';

function oaEnsureAuthCaptchaWidget() {
    const container = document.getElementById('authCaptchaContainer');
    if (!container || !window.turnstile || oaAuthCaptchaWidgetId !== null) return;

    try {
        oaAuthCaptchaWidgetId = window.turnstile.render(container, {
            sitekey: OA_AUTH_TURNSTILE_SITE_KEY,
            theme: 'dark',
            language: 'ru',
            callback(token) {
                oaAuthCaptchaToken = typeof token === 'string' ? token : '';
            },
            'expired-callback'() {
                oaAuthCaptchaToken = '';
            },
            'error-callback'() {
                oaAuthCaptchaToken = '';
                showAuthError('Проверка безопасности недоступна. Обновите страницу и попробуйте снова.');
            }
        });
    } catch (error) {
        oaAuthCaptchaWidgetId = null;
        oaAuthCaptchaToken = '';
        console.warn('Turnstile initialization failed:', error);
        showAuthError('Проверка безопасности недоступна. Попробуйте позже.');
    }
}

function oaResetAuthCaptcha() {
    oaAuthCaptchaToken = '';
    if (oaAuthCaptchaWidgetId === null || !window.turnstile) return;
    try {
        window.turnstile.reset(oaAuthCaptchaWidgetId);
    } catch (error) {
        console.warn('Turnstile reset failed:', error);
    }
}

function oaRequireAuthCaptcha() {
    if (!window.turnstile || oaAuthCaptchaWidgetId === null) {
        oaEnsureAuthCaptchaWidget();
        showAuthError('Проверка безопасности не загрузилась. Обновите страницу и попробуйте снова.');
        return '';
    }
    if (!oaAuthCaptchaToken) {
        showAuthError('Пройдите проверку безопасности перед продолжением');
        return '';
    }
    return oaAuthCaptchaToken;
}

let authMode = 'login';

function switchAuthTab(mode) {
    authMode = mode;
    const loginTab = document.getElementById('tab-login');
    const registerTab = document.getElementById('tab-register');
    loginTab.classList.toggle('active', mode === 'login');
    registerTab.classList.toggle('active', mode === 'register');
    loginTab.setAttribute('aria-selected', String(mode === 'login'));
    registerTab.setAttribute('aria-selected', String(mode === 'register'));
    document.getElementById('form-login').style.display = mode === 'login' ? 'block' : 'none';
    document.getElementById('form-register').style.display = mode === 'register' ? 'block' : 'none';
    document.getElementById('form-verify').style.display = 'none';
    const intro = document.getElementById('authIntro');
    if (intro) { intro.style.display = 'block'; intro.innerHTML = mode === 'login'
        ? '<h2>С возвращением!</h2><p>Продолжай смотреть, сохраняй прогресс и управляй списками.</p>'
        : '<h2>Создай свой аккаунт</h2><p>Собирай коллекцию, оценивай аниме и сохраняй историю просмотра.</p>'; }
    const captchaContainer = document.getElementById('authCaptchaContainer');
    if (captchaContainer) captchaContainer.style.display = 'flex';
    oaResetAuthCaptcha();
    oaEnsureAuthCaptchaWidget();
    showAuthError('');
}

function showAuthError(msg) {
    const el = document.getElementById('authError');
    if (!el) return;
    if (!msg) { el.classList.remove('active'); el.textContent = ''; return; }
    el.textContent = msg;
    el.classList.add('active');
}

async function handleLogin() {
    if (!supabaseClient) { showAuthError('Сервис авторизации недоступен'); return; }
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    if (!email || !password) { showAuthError('Заполните все поля'); return; }
    const captchaToken = oaRequireAuthCaptcha();
    if (!captchaToken) return;
    const btn = document.getElementById('login-btn');
    btn.disabled = true; btn.textContent = 'Вход...'; showAuthError('');
    try {
        const { data, error } = await supabaseClient.auth.signInWithPassword({
            email,
            password,
            options: { captchaToken }
        });
        if (error) throw error;
        oaUseSession(data.session);
        hideAuthScreen();
    } catch (error) {
        const status = Number(error?.status || 0);
        const retryable = error?.name === 'AuthRetryableFetchError' ||
            /network|fetch|timeout/i.test(String(error?.name || '') + ' ' + String(error?.message || ''));

        if (!navigator.onLine || retryable) {
            showAuthError('Не удалось связаться с сервисом авторизации. Проверьте подключение и попробуйте снова.');
        } else if (status === 429) {
            showAuthError('Слишком много попыток. Подождите немного и попробуйте снова.');
        } else if (status >= 500) {
            showAuthError('Сервис авторизации временно недоступен. Попробуйте позже.');
        } else {
            showAuthError('Неверный email или пароль');
        }
    } finally {
        oaResetAuthCaptcha();
        btn.disabled = false; btn.textContent = 'Войти';
    }
}

async function handleRegister() {
    if (!supabaseClient) { showAuthError('Сервис авторизации недоступен'); return; }
    const email = document.getElementById('reg-email').value.trim();
    const nickname = document.getElementById('reg-nickname').value.trim();
    const password = document.getElementById('reg-password').value;
    if (!email || !nickname || !password) { showAuthError('Заполните все поля'); return; }
    if (nickname.length < 3) { showAuthError('Никнейм должен быть не менее 3 символов'); return; }
    if (nickname.length > 12) { showAuthError('Никнейм должен быть не более 12 символов'); return; }
    if (!/^[a-zA-Z0-9_]+$/.test(nickname)) { showAuthError('Только латиница, цифры и _'); return; }
    if (password.length < 6) { showAuthError('Пароль должен быть не менее 6 символов'); return; }
    const captchaToken = oaRequireAuthCaptcha();
    if (!captchaToken) return;
    const btn = document.getElementById('register-btn');
    btn.disabled = true; btn.textContent = 'Проверка...'; showAuthError('');
    try {
        const { data: existing } = await supabaseClient.from('users').select('id').ilike('name', nickname).limit(1);
        if (existing && existing.length > 0) {
            showAuthError('Этот никнейм уже занят');
            btn.disabled = false; btn.textContent = 'Создать аккаунт';
            return;
        }
        btn.textContent = 'Регистрация...';
        const { data, error } = await supabaseClient.auth.signUp({
            email,
            password,
            options: { data: { nickname }, captchaToken }
        });
        if (error) throw error;
        if (data.session) {
            oaUseSession(data.session);
            hideAuthScreen();
            showToast('Добро пожаловать!');
            return;
        }
        PENDING_VERIFY_EMAIL = email;
        document.getElementById('form-register').style.display = 'none';
        document.getElementById('form-verify').style.display = 'block';
        const authIntro = document.getElementById('authIntro');
        if (authIntro) authIntro.style.display = 'none';
        const captchaContainer = document.getElementById('authCaptchaContainer');
        if (captchaContainer) captchaContainer.style.display = 'none';
        document.getElementById('authError').classList.remove('active');
        showToast('Код отправлен на почту!');
    } catch (e) {
        showAuthError(e.message || 'Ошибка регистрации');
    } finally {
        oaResetAuthCaptcha();
        btn.disabled = false; btn.textContent = 'Создать аккаунт';
    }
}

async function handleVerifyCode() {
    if (!supabaseClient) { showAuthError('Сервис авторизации недоступен'); return; }
    const code = document.getElementById('verify-code').value.trim();
    if (!code || code.length !== 8) { showAuthError('Введите 8-значный код'); return; }
    const btn = document.getElementById('verify-btn');
    btn.disabled = true; btn.textContent = 'Проверка...'; showAuthError('');
    try {
        const { data, error } = await supabaseClient.auth.verifyOtp({ email: PENDING_VERIFY_EMAIL, token: code, type: 'signup' });
        if (error) throw error;
        if (data.session) {
            oaUseSession(data.session);
            hideAuthScreen();
            showToast('Почта подтверждена!');
        }
    } catch {
        showAuthError('Неверный или просроченный код');
    } finally {
        btn.disabled = false; btn.textContent = 'Подтвердить';
    }
}

const OA_LOGIN_REQUIRED = 'Сначала войдите или зарегистрируйтесь на сайте';
const OA_PRIVATE_TABS = new Set(['profile', 'my', 'friends', 'history', 'shop', 'settings', 'preview', 'achievements', 'level']);
let oaAuthReturnFocus = null;

function showAuthScreen(message = '') {
    const dialog = document.getElementById('authScreen');
    if (!dialog || dialog.classList.contains('active') || MY_ID) return;
    oaAuthReturnFocus = document.activeElement;
    document.getElementById('authPrompt').textContent = message;
    document.querySelectorAll('.screen, .bottom-nav').forEach(node => { node.inert = true; });
    dialog.classList.add('active');
    const captchaContainer = document.getElementById('authCaptchaContainer');
    if (captchaContainer) captchaContainer.style.display = 'flex';
    oaEnsureAuthCaptchaWidget();
    const first = dialog.querySelector('#form-verify:not([style*="none"]) input') ||
        document.getElementById(authMode === 'register' ? 'reg-email' : 'login-email');
    first?.focus({preventScroll:true});
}
function hideAuthScreen() {
    const dialog = document.getElementById('authScreen');
    if (!dialog?.classList.contains('active')) return;
    if (dialog.contains(document.activeElement)) document.activeElement.blur();
    oaResetAuthCaptcha();
    dialog.classList.remove('active');
    document.querySelectorAll('.screen, .bottom-nav').forEach(node => { node.inert = false; });
    if (oaAuthReturnFocus?.isConnected) oaAuthReturnFocus.focus({preventScroll:true});
    oaAuthReturnFocus = null;
}
function oaRequireAccount() {
    if (MY_ID) return true;
    showAuthScreen(OA_LOGIN_REQUIRED);
    return false;
}
document.addEventListener('keydown', event => {
    const dialog = document.getElementById('authScreen');
    if (!dialog?.classList.contains('active')) return;
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); hideAuthScreen(); }
    if (event.key === 'Tab') {
        const controls = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')]
            .filter(el => el.getClientRects().length);
        const index = controls.indexOf(document.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === controls.length - 1)) {
            event.preventDefault();
            controls[event.shiftKey ? controls.length - 1 : 0]?.focus();
        }
    }
}, true);

function oaUseSession(session) {
    const account = session?.user?.id || null;
    oaDebug('auth_session_applied',{signedIn:Boolean(account),hasAccessToken:typeof session?.access_token==='string'});

    // Keep the home-header guest action in sync with the authoritative Supabase session.
    // Do this before the duplicate-session guard so repeated auth events also repair the UI.
    const guestLoginButton = document.getElementById('oa-guest-login');
    if (guestLoginButton) {
        guestLoginButton.hidden = Boolean(account);
        guestLoginButton.setAttribute('aria-hidden', String(Boolean(account)));
        guestLoginButton.tabIndex = account ? -1 : 0;
    }

    if (account === MY_ID) return;
    oaResumeRequestController?.abort();
    oaResumeRequestController = null;
    const wasSignedIn = Boolean(MY_ID);
    MY_ID = account;
    MY_PUBLIC_ID = null;
    MY_NAME = session?.user?.user_metadata?.nickname || (account ? 'Игрок' : 'Гость');
    MY_PHOTO_URL = ACTIVE_BANNER_URL = ACTIVE_EFFECT_CSS = ACTIVE_BADGE_URL = '';
    ACTIVE_TITLE_DATA = null;
    if (account) hideAuthScreen();
    // Supabase calls must run outside the auth callback.
    setTimeout(() => {
        if (MY_ID !== account) return;
        if (wasSignedIn) {
            closeStatusSheet();
            closeModal('levelModal');
            closeHeroNotifications();
            document.getElementById('levelUpPopup')?.classList.remove('show');
            document.getElementById('oa-episodes-history')?.remove();
            const screen = document.querySelector('.screen.active')?.id?.slice(7);
            if (OA_PRIVATE_TABS.has(screen) || screen === 'watch' || screen === 'episodes') {
                ++oaRecentRequest;
                switchTab('home');
            }
        }
        oaRenderContinueHome();
        oaRefreshReminderUI();

        const detail = document.querySelector('#screen-detail.active .oa-detail-save');
        if (detail?.dataset.animeId) void openAnimeDetail(detail.dataset.animeId, 'detail');
        if (account) {
            void oaLoadAccountProfile(account);
            oaStartPlayerProgressSync(account);
        } else {
            oaStartPlayerProgressSync(null);
        }
    }, 0);
}
async function oaLoadAccountProfile(account) {
    try {
        const { data: dbUser, error } = await supabaseClient.from('users').select('id').eq('id', account).maybeSingle();
        if (account !== MY_ID) return;
        if (!dbUser && !error) {
            await supabaseClient.from('users').upsert({id: account, name: MY_NAME, avatar_url: ''},
                {onConflict: 'id', ignoreDuplicates: true});
        }
    } catch (error) { console.error(error); }
    if (account === MY_ID) await loadProfileData().catch(error => console.error(error));
}
let oaAuthListener = null;
let oaAuthInitPromise = null;
function initAuth() {
    if (!supabaseClient) {
        showAuthError('Не удалось подключиться к сервису авторизации. Обновите страницу и попробуйте снова.');
        oaAuthReady = true; oaAuthReadyResolve();
        return Promise.resolve(null);
    }
    if (oaAuthInitPromise) return oaAuthInitPromise;

    // Subscribe before reading the session so sign-in events cannot be missed.
    oaAuthListener = supabaseClient.auth.onAuthStateChange((event, session) => {
        oaDebug('auth_event',{event,signedIn:Boolean(session?.user?.id),hasAccessToken:typeof session?.access_token==='string'});
        if (event === 'PASSWORD_RECOVERY') setTimeout(oaSettingsShowPasswordRecovery, 0);
        if (['INITIAL_SESSION', 'SIGNED_IN', 'SIGNED_OUT', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) {
            oaUseSession(session);
        }
    });

    oaAuthInitPromise = supabaseClient.auth.getSession()
        .then(({ data, error }) => {
            if (error) throw error;
            oaDebug('auth_get_session_ok',{signedIn:Boolean(data?.session?.user?.id),hasAccessToken:typeof data?.session?.access_token==='string'});
            // The auth event normally restores this first. This is a safe fallback
            // for delayed INITIAL_SESSION delivery; oaUseSession ignores duplicates.
            oaUseSession(data?.session || null);
            return data?.session || null;
        })
        .catch(error => {
            console.error('Не удалось восстановить сессию Supabase:', error);
            showAuthError('Не удалось восстановить сессию. Проверьте подключение и обновите страницу.');
            return null;
        });
    oaAuthInitPromise = oaAuthInitPromise.finally(() => { oaAuthReady = true; oaAuthReadyResolve(); });
    return oaAuthInitPromise;
}
async function signOut() {
    if (!supabaseClient || !MY_ID) return;
    try {
        const { error } = await supabaseClient.auth.signOut({scope: 'local'});
        if (error) throw error;
        oaUseSession(null);
    } catch (error) {
        console.error(error);
        showToast('Не удалось выйти из аккаунта. Попробуйте ещё раз.');
    }
}

// ==========================================
// 2. SKELETONS + RIPPLE
// ==========================================
const Skeletons = {
    cards(count = 6) {
        let h = '';
        for (let i = 0; i < count; i++) h += `<div class="skeleton-card"><div class="skeleton skeleton-poster"></div><div class="skeleton-card-title"></div></div>`;
        return h;
    },
    friends(count = 3) {
        let h = '';
        for (let i = 0; i < count; i++) h += `<div class="skeleton-friend"><div class="skeleton skeleton-circle"></div><div class="skeleton-friend-info"><div class="skeleton skeleton-text"></div><div class="skeleton skeleton-text short"></div></div></div>`;
        return h;
    },
    shopItems(count = 4) {
        let h = '';
        for (let i = 0; i < count; i++) h += `<div class="skeleton-shop-item"><div class="skeleton skeleton-shop-img"></div><div class="skeleton-shop-info"><div class="skeleton skeleton-text"></div><div class="skeleton skeleton-text short"></div></div></div>`;
        return h;
    }
};

document.addEventListener('pointerdown', function (e) {
    const btn = e.target.closest('.ripple-btn, .btn-primary, .filter-btn, .genre-pill, .my-list-tab, .tab-btn');
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const ripple = document.createElement('span');
    ripple.className = 'ripple';
    ripple.style.width = ripple.style.height = size + 'px';
    ripple.style.left = (e.clientX - rect.left - size / 2) + 'px';
    ripple.style.top = (e.clientY - rect.top - size / 2) + 'px';
    if (!btn.classList.contains('ripple-btn')) btn.classList.add('ripple-btn');
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 650);
}, { passive: true });

// ==========================================
// 3. API
// ==========================================
const OA_API_LEGACY_URL = 'https://onika-api.relaxdev.ru';
const OA_API_EDGE_URL = (() => {
    const value = document.querySelector('meta[name="oa-api-edge"]')?.content?.trim();
    if (!value) return '';
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password &&
            !url.port && url.pathname === '/' && !url.search && !url.hash ? url.origin : '';
    } catch { return ''; }
})();
const OA_API_ORIGINS = [...new Set([OA_API_EDGE_URL, OA_API_LEGACY_URL].filter(Boolean))];
const BACKEND_URL = OA_API_ORIGINS[0];
async function oaApiFetch(input, init = {}) {
    const source = new URL(input, BACKEND_URL);
    const debugStarted=Date.now(); oaDebug('api_request_start',{path:source.pathname,method:init.method||'GET'});
    if (!OA_API_ORIGINS.includes(source.origin)) throw new TypeError('Unsupported Onika API origin');
    const path = source.pathname + source.search;
    let lastError = null;
    for (let index = 0; index < OA_API_ORIGINS.length; index++) {
        const target = new URL(path, OA_API_ORIGINS[index]);
        try {
            const response = await fetch(target, init);
            oaDebug('api_response',{path,status:response.status,origin:target.origin,attempt:index+1,durationMs:Date.now()-debugStarted});
            if (index < OA_API_ORIGINS.length - 1 && [502, 503, 504].includes(response.status)) {
                await response.body?.cancel();
                continue;
            }
            return response;
        } catch (error) {
            oaDebug('api_fetch_failed',{path,origin:target.origin,name:error?.name,message:error?.message,attempt:index+1,durationMs:Date.now()-debugStarted});
            if (init.signal?.aborted) throw error;
            lastError = error;
        }
    }
    throw lastError || new Error('All Onika API endpoints are unavailable');
}
const SHIKIMORI_API_URL = 'https://shikimori.io/api';

// Shikimori остаётся источником постеров и основой идентификации аниме; Kitsu используется для широких баннеров.
const CUSTOM_ANIME_IMAGES = new Map();
const CUSTOM_ANIME_IMAGE_REQUESTS = new Map();
const KITSU_MEDIA_CACHE = new Map();

function oaMediaTitleKey(value) {
    return String(value || '').normalize('NFKC').toLowerCase()
        .replace(/[’'":!?.,()[\]{}]/g, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
function oaMediaDescription(value) {
    return String(value || '').replace(/<br\s*\/?\s*>/gi, '\n')
        .replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/[ \t]+\n/g, '\n').trim();
}
async function oaFindKitsuBanner(anime, shikiId) {
    const cacheKey = 'kitsu:' + shikiId;
    if (KITSU_MEDIA_CACHE.has(cacheKey)) return KITSU_MEDIA_CACHE.get(cacheKey);
    const rawTitles = [
        anime?.title_raw, anime?.name, anime?.title, anime?.russian, anime?.title_ru,
        anime?.english, anime?.title_en, anime?.title_english, anime?.japanese,
        anime?.title_jp, anime?.title_japanese, anime?.title_original,
        ...(Array.isArray(anime?.synonyms) ? anime.synonyms : [])
    ];
    const titles = [...new Set(rawTitles.map(value => String(value || '').trim()).filter(value => value.length >= 2))].slice(0, 4);
    if (!titles.length) return null;
    const normalize = value => oaMediaTitleKey(value);
    const yearText = String(anime?.year || anime?.aired_on || anime?.aired?.from || '');
    const yearMatch = yearText.match(/(?:19|20)\d{2}/);
    const year = yearMatch ? Number(yearMatch[0]) : null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const candidates = new Map();
    try {
        for (const title of titles) {
            if (controller.signal.aborted) break;
            try {
                const url = new URL('https://kitsu.io/api/edge/anime');
                url.searchParams.set('filter[text]', title);
                url.searchParams.set('page[limit]', '20');
                const response = await fetch(url.toString(), {
                    signal: controller.signal,
                    headers: { 'Accept': 'application/vnd.api+json' }
                });
                if (!response.ok) throw new Error('Kitsu HTTP ' + response.status);
                const payload = await response.json();
                for (const row of (Array.isArray(payload?.data) ? payload.data : [])) {
                    const attrs = row?.attributes || {};
                    const names = [
                        attrs.canonicalTitle, ...Object.values(attrs.titles || {}),
                        ...(Array.isArray(attrs.abbreviatedTitles) ? attrs.abbreviatedTitles : [])
                    ].map(normalize).filter(Boolean);
                    const wanted = normalize(title);
                    let score = names.includes(wanted) ? 1 : 0;
                    if (!score) {
                        const tokens = value => new Set(normalize(value).split(' ').filter(token => token.length > 1));
                        const target = tokens(title);
                        for (const name of names) {
                            const other = tokens(name);
                            const overlap = [...target].filter(token => other.has(token)).length;
                            score = Math.max(score, overlap / Math.max(target.size, other.size, 1));
                        }
                    }
                    const cover = attrs.coverImage?.original || attrs.coverImage?.large || '';
                    if (!cover || score < 0.84) continue;
                    const start = String(attrs.startDate || '').match(/(?:19|20)\d{2}/);
                    const yearMatchScore = Number(Boolean(year && start && Number(start[0]) === year));
                    const previous = candidates.get(row.id);
                    const candidate = { id:row.id, cover, description:oaMediaDescription(attrs.description), score, yearMatchScore };
                    if (!previous || candidate.score + candidate.yearMatchScore * 0.05 > previous.score + previous.yearMatchScore * 0.05) {
                        candidates.set(row.id,candidate);
                    }
                }
            } catch (error) {
                oaDebug('kitsu_title_search_error',{shikimoriId:shikiId,query:title,name:error?.name,message:error?.message});
            }
        }
        const best = [...candidates.values()].sort((a,b) =>
            b.score - a.score || b.yearMatchScore - a.yearMatchScore
        )[0];
        if (!best) {
            oaDebug('kitsu_no_banner_match',{shikimoriId:shikiId,titles:titles.length});
            KITSU_MEDIA_CACHE.set(cacheKey, null);
            return null;
        }
        const result = { banner_url:best.cover, description:best.description || '', kitsu_id:best.id, image_source:'kitsu' };
        KITSU_MEDIA_CACHE.set(cacheKey,result);
        oaDebug('kitsu_banner_selected',{shikimoriId:shikiId,kitsuId:best.id,matchScore:best.score});
        return result;
    } catch (error) {
        oaDebug('kitsu_lookup_failed',{shikimoriId:shikiId,name:error?.name,message:error?.message});
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// Старый API изображений используется только как резервный источник.
async function loadCustomAnimeImages(ids) {
    const requested = [...new Set((ids || []).map(value => Number(String(value).replace(/^shikimori_/, ''))))]
        .filter(id => Number.isSafeInteger(id) && id > 0);
    const missing = requested.filter(id => !CUSTOM_ANIME_IMAGES.has(String(id)) && !CUSTOM_ANIME_IMAGE_REQUESTS.has(String(id)));
    for (let offset = 0; offset < missing.length; offset += 80) {
        const batch = missing.slice(offset, offset + 80);
        let batchRequest;
        batchRequest = Promise.resolve().then(async () => {
            const endpoint = document.querySelector('meta[name="oa-images-api"]')?.content || '/api/anime-images';
            const url = new URL(endpoint, BACKEND_URL);
            url.searchParams.set('ids', batch.join(','));
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 4000);
            try {
                const response = await oaApiFetch(url, { signal: controller.signal });
                if (!response.ok) throw new Error('HTTP ' + response.status);
                const body = await response.json();
                const data = body?.data ?? body;
                const rows = [data?.anime_imeges, data?.items, data?.animes, data?.results, data].find(Array.isArray);
                if (!rows) return;
                const expected = new Set(batch.map(String));
                for (const row of rows) {
                    const id = String(row?.shikimori_id ?? row?.shikimoriId ?? row?.id ?? '').replace(/^shikimori_/, '');
                    if (!expected.has(id)) continue;
                    const images = row.anime_imeges ?? row;
                    const poster_url = typeof (images.poster_url ?? images.poster) === 'string' ? (images.poster_url ?? images.poster) : '';
                    const banner_url = typeof (images.banner_url ?? images.banner) === 'string' ? (images.banner_url ?? images.banner) : '';
                    if (poster_url || banner_url) CUSTOM_ANIME_IMAGES.set(id, { poster_url, banner_url });
                }
                for (const id of expected) if (!CUSTOM_ANIME_IMAGES.has(id)) CUSTOM_ANIME_IMAGES.set(id, null);
            } catch (error) {
                if (error?.name !== 'AbortError') console.warn('Резервные изображения API:', error);
            } finally {
                clearTimeout(timer);
                for (const id of batch) if (CUSTOM_ANIME_IMAGE_REQUESTS.get(String(id)) === batchRequest) CUSTOM_ANIME_IMAGE_REQUESTS.delete(String(id));
            }
        });
        for (const id of batch) CUSTOM_ANIME_IMAGE_REQUESTS.set(String(id), batchRequest);
    }
    await Promise.all(requested.map(id => CUSTOM_ANIME_IMAGE_REQUESTS.get(String(id))).filter(Boolean));
}
function applyCustomAnimeImages(anime) {
    if (!anime) return anime;
    const id = String(anime.shikimoriId || anime.rawId || String(anime.id || '').replace(/^shikimori_/, ''));
    const custom = CUSTOM_ANIME_IMAGES.get(id);
    if (!custom) return anime;
    // Постеры всегда остаются из Shikimori. Внешний источник меняет только баннер.
    if (custom.banner_url) { anime.banner = custom.banner_url; anime.banner_url = custom.banner_url; }
    return anime;
}
async function applyCustomAnimeImagesBatch(items) {
    const list = (items || []).filter(Boolean);
    // Shikimori supplies posters; Kitsu supplies wide banners.
    await processWithLimit(list, 4, async anime => {
        const id = String(anime.shikimoriId || anime.rawId || String(anime.id || '').replace(/^shikimori_/, ''));
        const media = await oaFindKitsuBanner(anime, id);
        if (!media?.banner_url) {
            oaDebug('hero_banner_unavailable',{shikimoriId:id});
            return;
        }
        CUSTOM_ANIME_IMAGES.set(id, { banner_url: media.banner_url });
        const numericId = Number(id);
        if (Number.isSafeInteger(numericId) && numericId > 0) {
            void oaApiFetch(new URL('/api/anime-images', BACKEND_URL), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ shikimori_id: numericId, banner_url: media.banner_url })
            }).then(response => {
                if (!response.ok) throw new Error('HTTP ' + response.status);
            }).catch(error => oaDebug('kitsu_banner_persist_failed', {
                shikimoriId: id, name: error?.name, message: error?.message
            }));
        }
        applyCustomAnimeImages(anime);
        oaDebug('hero_banner_applied',{shikimoriId:id,source:media.image_source || 'kitsu',hasBanner:true});
        if ((!anime.description || /^описание отсутствует\.?$/i.test(String(anime.description).trim())) && media.description) anime.description = media.description;
    });
    return list;
}

const OA_SHIKI_KINDS = new Set(['tv', 'movie', 'ona']);
const OA_SHIKI_AGES = new Map([
    ['g', '0+'], ['pg', '6+'], ['pg_13', '12+'], ['r', '16+'], ['r_plus', '18+']
]);
function oaShikiCode(value) { return typeof value === 'string' ? value.trim().toLowerCase() : ''; }
function oaShikiRating(row) {
    for (const raw of [row?.contentRating, row?.age_rating, row?.content_rating, row?.rating_code, row?.rating]) {
        const code = oaShikiCode(raw).replace(/-/g, '_');
        if (OA_SHIKI_AGES.has(code) || code === 'rx' || code === 'none') return code;
    }
    return '';
}
function oaShikiHasHentai(row) {
    return oaShikiRating(row) === 'rx' || (Array.isArray(row?.genres) && row.genres.some(genre =>
        [genre?.id, genre?.name, genre?.russian, genre].some(value =>
            ['12', 'hentai', 'хентай'].includes(String(value ?? '').trim().toLowerCase()))));
}
function oaShikiListed(row) {
    return OA_SHIKI_KINDS.has(oaShikiCode(row?.kind)) && !oaShikiHasHentai(row);
}
function oaAgeBadge(anime, position = '') {
    const age = OA_SHIKI_AGES.get(oaShikiRating(anime));
    return age ? `<span class="oa-age${position ? ' oa-age--' + position : ''}" aria-label="Возрастная метка ${age}">${age}</span>` : '';
}
const API_Shikimori = {
    async _fetchJson(url, signal) {
        const response = await oaApiFetch(url, {
            signal,
            headers: { Accept: 'application/json', 'User-Agent': 'OnikaAnime/1.0' }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
        return response.json();
    },
    async request(path, signal) {
        const cleanPath = String(path || '').replace(/^\/+/, '');
        const backendUrl = `${BACKEND_URL}/api/catalog?path=${encodeURIComponent('/' + cleanPath)}`;
        return this._fetchJson(backendUrl, signal);
    },
    async get(id, signal) {
        const sid = encodeURIComponent(id);
        try {
            // Детали также сначала берём из серверного кэша RelaxDev.
            const row = await this._fetchJson(`${BACKEND_URL}/api/anime/${sid}`, signal);
            return {
                id: row.shikimori_id,
                mal_id: row.mal_id ?? row.myanimelist_id ?? row.myAnimeListId ?? row.malId ?? null,
                name: row.title_en,
                russian: row.title_ru,
                description: row.description,
                score: row.rating,
                rates_scores_stats: row.rates_scores_stats,
                rates_count: row.rates_count ?? row.rating_votes,
                episodes: row.episodes,
                aired_on: row.release_year ? `${row.release_year}-01-01` : null,
                status: row.status,
                kind: row.kind,
                contentRating: oaShikiRating(row),
                genres: (row.genres || []).map(genre => typeof genre === 'string' ? { name: genre, russian: genre } : genre),
                image: { original: row.poster_path },
                __cachedScreenshots: row.screenshots || []
            };
        } catch (backendError) {
            if (signal?.aborted) throw backendError;
            throw backendError;
        }
    },
    async list(params, signal) {
        const query = new URLSearchParams(params);
        query.set('kind', [...OA_SHIKI_KINDS].join(','));
        query.set('rating', '!rx');
        query.set('genre', [query.get('genre'), '!12'].filter(Boolean).join(','));
        const body = await this.request(`/animes?${query}`, signal);
        if (!Array.isArray(body)) throw new Error('Unexpected Shikimori list response');
        const eligible = body.filter(oaShikiListed);
        const ids = [...new Set(eligible.map(row => String(row.id)).filter(id => /^[1-9]\d*$/.test(id)))];
        if (!ids.length) return eligible;
        const metadata = await this.listMetadata(ids, signal);
        return eligible.map(row => {
            const extra = metadata.get(String(row.id));
            return extra ? { ...row, mal_id: extra.mal_id ?? extra.myanimelist_id ?? row.mal_id ?? row.myanimelist_id ?? null,
                poster: extra.poster || row.poster, contentRating: oaShikiRating(extra) || oaShikiRating(row),
                genres: extra.genres?.length ? extra.genres : row.genres } : row;
        }).filter(oaShikiListed);
    },
    async listMetadata(ids, signal) {
        const controller = new AbortController();
        if (signal?.aborted) throw signal.reason;
        const abort = () => controller.abort(signal.reason);
        signal?.addEventListener('abort', abort, { once: true });
        const timer = setTimeout(() => controller.abort(), 5500);
        try {
            const url = new URL('/api/shikimori-metadata', BACKEND_URL);
            url.searchParams.set('ids', ids.join(','));
            const response = await oaApiFetch(url, {
                signal: controller.signal,
                headers: { Accept: 'application/json' }
            });
            if (!response.ok) throw new Error(`Metadata HTTP ${response.status}`);
            const body = await response.json();
            const rows = body?.data?.animes;
            return new Map(Array.isArray(rows) ? rows.map(row => [String(row.id), row]) : []);
        } catch (error) {
            if (signal?.aborted) throw error;
            return new Map();
        } finally {
            clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
        }
    },
    async find(title, signal) {
        const q = String(title || '').trim();
        if (!q) return null;
        const list = await this.list({ search: q, limit: 1 }, signal);
        return Array.isArray(list) ? (list[0] || null) : null;
    }
};

function cleanAnimeDescription(value) {
    value = String(value ?? '')
        .replace(/\[\/?(?:anime|manga|ranobe|character|person|club|user|url|b|i|u|s|quote|spoiler|size|color)(?:=[^\]\r\n]*)?\]/gi, '')
        .replace(/[\t ]*\[([^\[\]\r\n]+)\]/g, (match, label) => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(label) && !/[\p{Script=Cyrillic}\p{Script=Latin}]/u.test(label) ? '' : match);
    return String(value || 'Описание отсутствует.')
        .replace(/\\[\\[[^\\]]*\\]\\]/g, '').replace(/<[^>]*>/g, '').trim() || 'Описание отсутствует.';
}
function getAnimeRatingVotes(anime) {
    const count = Number(anime.rates_count);
    if (Number.isSafeInteger(count) && count > 0) return count;
    return (Array.isArray(anime.rates_scores_stats) ? anime.rates_scores_stats : [])
        .reduce((total, row) => {
            const votes = Number(row?.value);
            return total + (Number.isSafeInteger(votes) && votes > 0 ? votes : 0);
        }, 0);
}

function formatAnimeRatingVotes(count) {
    return new Intl.NumberFormat('ru-RU').format(count) + ' ' +
        ({one:'оценка', few:'оценки', many:'оценок', other:'оценок'})[new Intl.PluralRules('ru-RU').select(count)];
}

async function loadDetailRatingVotes(anime, label) {
    const id = getAnimeShikimoriId(anime);
    if (!label || !id || anime.ratingVotes > 0) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
        const details = await API_Shikimori.request(`/animes/${encodeURIComponent(id)}`, controller.signal);
        const count = getAnimeRatingVotes(details);
        if (count > 0) {
            anime.ratingVotes = count;
            label.textContent = formatAnimeRatingVotes(count);
            label.hidden = false;
        }
    } catch (error) {
        if (error?.name !== 'AbortError') console.warn('Rating count unavailable:', error);
    } finally {
        clearTimeout(timeout);
    }
}

function oaPosterCandidates(poster, legacy) {
    return [...new Set([poster?.mainUrl, poster?.originalUrl, legacy?.original, legacy?.preview, legacy?.x96]
        .map(safeUrl).filter(url => url && !/(?:^|\/)(?:404|missing|no[-_]?(?:image|poster)|placeholder)(?:[._/-]|$)/i.test(new URL(url).pathname)))];
}

function oaPosterFallbackAttr(anime, current) {
    const candidates = anime.posterCandidates || anime.images?.jpg?.alternatives || [];
    return `data-poster-fallback="${escapeHTML(JSON.stringify([...new Set(candidates.map(safeUrl).filter(url => url && url !== current))]))}"`;
}

function oaUseNextPoster(image) {
    const candidates = JSON.parse(image.dataset.posterFallback || '[]');
    const next = candidates.shift() || PLACEHOLDER_POSTER;
    image.dataset.posterFallback = JSON.stringify(candidates);
    if (image.getAttribute('src') !== next) image.src = next;
}

function normalizeAnime(shiki, _unused = null, screenshots = []) {
    if (!shiki) return null;
    const titleRaw = shiki.name || 'Без названия';
    const titleRu = shiki.russian || titleRaw;
    const posterCandidates = oaPosterCandidates(shiki.poster, shiki.image);
    const poster = posterCandidates[0] || '';
    const rawId = shiki.id;
    if (!rawId) return null;
    const year = shiki.aired_on ? String(shiki.aired_on).slice(0, 4) : '--';
    const ratingVotes = getAnimeRatingVotes(shiki);
    return {
        id: `shikimori_${rawId}`, rawId, shikimoriId: rawId,
        mal_id: shiki.mal_id || shiki.myanimelist_id || shiki.myAnimeListId || null,
        idMal: shiki.mal_id || shiki.myanimelist_id || shiki.myAnimeListId || null,
        title_ru: titleRu, title_raw: titleRaw, title: titleRu, year,
        premiereDate: shiki.aired_on || shiki.aired?.from || shiki.start_date || null,
        trailerUrl: shiki.trailer?.url || shiki.trailer_url || null,
        episodes: shiki.episodes || '?',
        images: { jpg: { image_url: poster, alternatives: posterCandidates.slice(1) }, webp: { image_url: poster, alternatives: posterCandidates.slice(1) } }, poster, posterCandidates, banner: '',
        description: cleanAnimeDescription(shiki.description),
        screenshots: (screenshots || []).map(x => typeof x === 'string' ? x : (x?.original || x?.preview)).filter(Boolean),
        genres: (shiki.genres || []).map(g => g?.russian || g?.name).filter(Boolean),
        score: shiki.score || 0, ratingVotes, status: shiki.status || '',
        kind: oaShikiCode(shiki.kind), contentRating: oaShikiRating(shiki), trailerId: null,
        nextEpisodeAt: shiki.next_episode_at || null,
        nextEpisodeNumber: shiki.next_episode || null,
        relations: null, nextAiringEpisode: null
    };
}

async function getCachedAnimeBatch(ids, refreshPosters = false) {
    const clean = [...new Set((ids || [])
        .map(x => Number(String(x).replace(/^shikimori_/, '')))
        .filter(x => Number.isSafeInteger(x) && x > 0))];
    if (!clean.length) return new Map();
    try {
        const response = await oaApiFetch(`${BACKEND_URL}/api/anime-catalog?ids=${clean.join(',')}`, {
            headers: { Accept: 'application/json' }
        });
        if (!response.ok) return new Map();
        const rows = await response.json();
        const entries = Array.isArray(rows) ? rows : [];
        const posterRows = new Map();
        if (refreshPosters) {
            const ids = [...new Set(entries.map(row => String(row.shikimori_id)).filter(id => /^[1-9]\d*$/.test(id)))];
            const groups = Array.from({length: Math.ceil(ids.length / 50)}, (_, index) => ids.slice(index * 50, index * 50 + 50));
            await processWithLimit(groups, 2, async group => {
                for (const [id, row] of await API_Shikimori.listMetadata(group)) posterRows.set(id, row.poster);
            });
        }
        return new Map(entries.map(x => {
            const posters = oaPosterCandidates(posterRows.get(String(x.shikimori_id)), {original: x.poster_path});
            return [String(x.shikimori_id), {
            title_ru: x.title_ru, title_raw: x.title_en, image_url: refreshPosters ? posters[0] : x.poster_path, posterCandidates: posters,
            year: x.release_year, episodes: x.episodes, description: x.description,
            genres: x.genres || [], score: x.rating, status: x.status, kind: x.kind, contentRating: oaShikiRating(x)
            }];
        }));
    } catch { return new Map(); }
}
async function saveCachedAnimeBatch() {}
async function processWithLimit(items, limit, fn) {
    const out = new Array(items.length); let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) { const i = cursor++; try { out[i] = await fn(items[i], i); } catch (e) { if (e?.name !== 'AbortError') console.warn('Anime item failed:', e); out[i] = null; } }
    }));
    return out;
}
async function buildAnimeObjectsBatch(items) {
    return (items || []).map(x => normalizeAnime(x?.shiki || x, null, x?.screenshots || [])).filter(Boolean);
}

const API = {
    _cache: new Map(), _CACHE_MAX: 200,
    _CACHE_STALE_MAX: 7 * 24 * 60 * 60 * 1000,
    _cacheKey(key) { return `onika:api-cache:v3:${key}`; },
    _setCache(key, data, time = Date.now()) {
        if (this._cache.size >= this._CACHE_MAX && !this._cache.has(key)) {
            this._cache.delete(this._cache.keys().next().value);
        }
        this._cache.set(key, { d: data, t: time });
        try {
            localStorage.setItem(this._cacheKey(key), JSON.stringify({ time, data }));
        } catch (error) {
            // Storage can be disabled or full. Keep the in-memory fallback.
            if (error?.name !== 'QuotaExceededError') console.debug('Onika API cache storage unavailable');
        }
    },
    _getStaleCache(key) {
        const memory = this._cache.get(key);
        if (memory && Date.now() - memory.t <= this._CACHE_STALE_MAX) return memory;
        try {
            const stored = JSON.parse(localStorage.getItem(this._cacheKey(key)) || 'null');
            if (stored && Number.isFinite(stored.time) && Object.prototype.hasOwnProperty.call(stored, 'data') &&
                Date.now() - stored.time <= this._CACHE_STALE_MAX) {
                this._cache.set(key, { d: stored.data, t: stored.time });
                return { d: stored.data, t: stored.time };
            }
        } catch {}
        return null;
    },
    _isTemporaryCacheError(error) {
        if (!error || error.name === 'AbortError') return false;
        if (error instanceof TypeError) return true;
        const message = String(error.message || error);
        const status = Number(message.match(/HTTP\s+(\d{3})/i)?.[1] || error.status || 0);
        if (status >= 500 && status <= 599) return true;
        return !status && /network|failed to fetch|load failed|timeout|temporar|fetch failed/i.test(message);
    },
    async _cached(key, fn) {
        // Network-first: every visit asks the public API for fresh data.
        // The last successful exact-query response is used only on transient failure.
        const stale = this._getStaleCache(key);
        try {
            const data = await fn();
            // Empty arrays are valid fresh results and must replace old data.
            this._setCache(key, data);
            return data;
        } catch (error) {
            if (error?.name === 'AbortError') throw error;
            if (stale && this._isTemporaryCacheError(error)) {
                console.warn('API временно недоступен, использую сохранённый ответ:', key, error);
                return stale.d;
            }
            throw error;
        }
    },
    async _resolve(shiki, signal) {
        if (!shiki || oaShikiHasHentai(shiki) || (shiki.kind && !OA_SHIKI_KINDS.has(oaShikiCode(shiki.kind)))) return null;
        if (!oaShikiRating(shiki) || !shiki.kind) {
            try {
                const detail = await API_Shikimori.request(`/animes/${encodeURIComponent(shiki.id)}`, signal);
                if (detail?.id) shiki = { ...shiki, kind: detail.kind || shiki.kind,
                    contentRating: oaShikiRating(detail) || oaShikiRating(shiki), genres: detail.genres || shiki.genres };
            } catch (error) { if (signal?.aborted) throw error; }
        }
        if (oaShikiHasHentai(shiki) || (shiki.kind && !OA_SHIKI_KINDS.has(oaShikiCode(shiki.kind)))) return null;
        const sid = String(shiki.id ?? '');
        const posterLookup = /^[1-9]\d*$/.test(sid) && !shiki.poster?.mainUrl && !shiki.poster?.originalUrl
            ? API_Shikimori.listMetadata([sid], signal).then(rows => rows.get(sid)?.poster, () => null)
            : Promise.resolve(shiki.poster);
        let shots = shiki.__cachedScreenshots || [];
        if (!shots.length) {
            try { shots = await API_Shikimori.request(`/animes/${encodeURIComponent(shiki.id)}/screenshots`, signal); }
            catch (e) { if (e?.name === 'AbortError') throw e; console.warn('Screenshots request failed:', e); }
        }
        const poster = await posterLookup;
        return normalizeAnime(poster ? { ...shiki, poster } : shiki, null, Array.isArray(shots) ? shots : []);
    },
    async _list(params, signal) {
        const list = await API_Shikimori.list(params, signal);
        return list.map(item => normalizeAnime(item)).filter(Boolean);
    },
    getCatalog(page = 1, limit = 30, filters = {}, signal) {
        const key = `catalog_${page}_${limit}_${JSON.stringify(filters)}`;
        return this._cached(key, async () => {
            const params = new URLSearchParams({ limit: String(Math.min(Number(limit) || 30, 50)), page: String(Math.max(1, Number(page) || 1)), order: filters?.sort === 'ranked' ? 'ranked' : 'popularity' });
            if (filters?.search) params.set('search', filters.search);
            if (filters?.year) params.set('season', `${filters.year}`);
            const genre = GENRES?.find(g => g.name === filters?.genre || g.ru === filters?.genre);
            if (genre) params.set('genre', genre.id);
            if (filters?.status) params.set('status', filters.status);
            return this._list(params, signal);
        });
    },
    getDetails(id, signal) {
        const sid = String(id).replace(/^shikimori_/, '');
        return this._cached(`detail_${sid}`, async () => this._resolve(await API_Shikimori.get(sid, signal), signal));
    },
    async getHome(signal) {
        const payload = await this._cached('home_payload_v1', async () => {
            const response = await oaApiFetch(`${BACKEND_URL}/api/home`, {
                signal,
                headers: { Accept: 'application/json' }
            });
            if (!response.ok) throw new Error(`Home API HTTP ${response.status}`);
            return response.json();
        });
        const toList = value => Array.isArray(value) ? this._list(value, signal) : Promise.resolve([]);
        const [hero, seasonal, popular, upcoming] = await Promise.all([
            toList(payload.hero), toList(payload.seasonal),
            toList(payload.popular), toList(payload.upcoming)
        ]);
        return { hero, seasonal, popular, upcoming, errors: payload.errors || [] };
    },
    async getCalendar(signal) {
        // The edge calendar aggregates current schedules and falls back between
        // providers. Ask it first so an empty/legacy catalog response cannot mask it.
        const timezone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; } })();
        let edgeError = null;
        try {
            const url = new URL('/api/calendar', BACKEND_URL);
            url.searchParams.set('timezone', timezone);
            const payload = await this._fetchJson(url, signal);
            const rows = Array.isArray(payload) ? payload
                : Array.isArray(payload?.items) ? payload.items
                : Array.isArray(payload?.data) ? payload.data : null;
            if (!rows) throw new Error('Calendar API вернул неожиданный формат');
            return rows;
        } catch (error) {
            edgeError = error;
            if (signal?.aborted) throw error;
        }
        // Secondary fresh Shikimori request if the edge calendar is unavailable.
        try {
            const fresh = await this.request('calendar?censored=true', signal);
            if (Array.isArray(fresh)) return fresh;
            throw new Error('Unexpected Shikimori calendar response');
        } catch (apiError) {
            if (signal?.aborted) throw apiError;
            throw edgeError || apiError;
        }
    },
    async getRandom(limit = 5, signal) {
        const list = [...await this._cached('random_pool', () => this._list({ limit: 50, order: 'popularity' }, signal))];
        for (let i = list.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [list[i], list[j]] = [list[j], list[i]];
        }
        return list.slice(0, limit);
    },
    getSeasonal(limit = 6, signal, page = 1) {
        const d = new Date(), season = ['winter', 'spring', 'summer', 'fall'][Math.floor(d.getMonth() / 3)] + '_' + d.getFullYear();
        return this._cached(`season_${season}_${limit}_${page}`, async () => {
            return this._list({ season, status: 'ongoing', limit, page, order: 'popularity' }, signal);
        });
    },
    getUpcoming(limit = 6, signal, page = 1) {
        return this._cached(`upcoming_${limit}_${page}`, () => this._list({ status: 'anons', limit, page, order: 'popularity' }, signal));
    },
    getTopRated(limit = 6, signal, page = 1) {
        return this._cached(`top_${limit}_${page}`, async () => this._list({ limit, page, order: 'ranked' }, signal));
    }
};

// Старые объявления плеера удалены: используется единый блок AniLiberty ниже.

let catalogPage = 1, isCatalogLoading = false, hasMoreCatalog = true, catalogRequestVersion = 0;
let currentFilters = { search: '', genre: '', year: '', status: '', sort: 'popularity' };
let currentMyListFilter = 'all', previousScreen = 'catalog', searchDebounceTimer;
let currentShopTab = 'banners';
let isPreviewMode = false, previewItem = null, savedStats = null, previewReturnShopView = 'catalog';
let currentShopView = 'catalog';

const GENRES = [
    { id: '1', name: 'Action', ru: 'Экшен' }, { id: '22', name: 'Romance', ru: 'Романтика' },
    { id: '4', name: 'Comedy', ru: 'Комедия' }, { id: '10', name: 'Fantasy', ru: 'Фэнтези' },
    { id: '8', name: 'Drama', ru: 'Драма' }, { id: '2', name: 'Adventure', ru: 'Приключения' },
    { id: '24', name: 'Sci-Fi', ru: 'Фантастика' }, { id: '36', name: 'Slice of Life', ru: 'Повседневность' },
    { id: '41', name: 'Thriller', ru: 'Триллер' }, { id: '14', name: 'Horror', ru: 'Ужасы' },
    { id: '7', name: 'Mystery', ru: 'Детектив' }
];
const YEARS = [{ id: '2024', name: '2024' }, { id: '2023', name: '2023' }, { id: '2022', name: '2022' }, { id: '2021', name: '2021' }, { id: '2020', name: '2020' }];
const STATUSES = [{ id: 'ongoing', name: 'Онгоинг' }, { id: 'released', name: 'Завершено' }, { id: 'anons', name: 'Анонс' }];
const SORTS = [{ id: 'popularity', name: 'По популярности' }, { id: 'ranked', name: 'По рейтингу' }, { id: 'aired_on', name: 'Новинки' }, { id: 'newest', name: 'Сначала новые' }, { id: 'oldest', name: 'Сначала старые' }];

let activeBottomTab = 'home';

function switchTab(tabName) {
    if (OA_PRIVATE_TABS.has(tabName) && !oaRequireAccount()) return;
    // Leave native fullscreen before hiding the player screen. Otherwise some
    // mobile browsers keep the now-hidden fullscreen element and paint black.
    if (tabName !== 'watch') {
        const watchScreen = document.getElementById('screen-watch');
        const watchStage = document.getElementById('watch-player-container');
        const fullscreenElement = document.fullscreenElement;
        if (fullscreenElement === watchScreen || fullscreenElement === watchStage) {
            document.exitFullscreen?.().catch(error => console.warn('Не удалось закрыть полноэкранный режим:', error));
        }
        watchScreen?.classList.remove('oa-landscape-fallback');
        watchStage?.classList.remove('oa-landscape-fallback');
        try { window.screen.orientation?.unlock?.(); } catch (_) {}
    }
    if (tabName !== 'home' && document.getElementById('screen-home')?.classList.contains('active')) ++oaHomeVisit;
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const scr = document.getElementById(`screen-${tabName}`);
    if (scr) scr.classList.add('active');
    // Let the browser paint the destination screen before media/HLS teardown.
    // video.load() and HLS destruction can block the main thread on mobile.
    if (tabName !== 'watch') {
        const player = oaActivePlayer;
        oaActivePlayer = null;
        if (player) setTimeout(() => {
            try { player.destroy(); }
            catch (error) { console.error('Ошибка очистки плеера:', error); }
        }, 0);
    }

    const nav = document.querySelector('.bottom-nav');
    if (nav) {
        if (tabName === 'shop' || tabName === 'settings' || tabName === 'preview' || tabName === 'watch') nav.style.display = 'none';
        else nav.style.display = 'flex';
    }

    if (['home', 'catalog', 'my', 'friends', 'profile'].includes(tabName)) activeBottomTab = tabName;
    if (tabName === 'collection') activeBottomTab = 'home';
    if (tabName === 'history') activeBottomTab = oaHistoryFromHome ? 'home' : 'profile';
    if (tabName === 'achievements' || tabName === 'level' || tabName === 'settings') activeBottomTab = 'profile';
    nav?.querySelectorAll('[data-tab]').forEach(item => {
        const active = item.dataset.tab === activeBottomTab;
        item.classList.toggle('active', active);
        if (active) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
    });

    if (tabName !== 'home') stopSlideShow();
    else { oaRenderContinueHome(); if (heroData.length) startSlideShow(); }

    if (tabName !== 'home') oaCalendarRequestController?.abort();
    if (tabName === 'profile') loadProfileData();
    if (tabName === 'settings') oaSettingsInit();
    if (tabName === 'catalog' && document.getElementById('catalog-grid').children.length === 0) {
        initCatalogFilters();
        loadCatalog(true);
    }
    if (tabName === 'my') renderMyList();
    if (tabName === 'voice') { document.getElementById('voice-title').textContent = 'Выбор озвучки'; renderVoiceSelection(); }
    if (tabName === 'player') { document.getElementById('player-title').textContent = 'Выбор плеера'; renderPlayerSelection(); }
    if (tabName === 'episodes') { document.getElementById('eps-title').textContent = 'Выбор серии'; renderEpisodesSelection(); }
    if (tabName === 'friends') {
        const friendIdEl = document.getElementById('my-friend-id');
        if (friendIdEl) friendIdEl.textContent = MY_PUBLIC_ID || '...';
        loadFriends();
    }
    if (tabName === 'achievements') { renderAchievementsPage(); void oaRefreshAchievements(); }
    if (tabName === 'level') { renderLevelPage(); void oaRefreshLevelPage(); }
    if (tabName === 'history') {
        renderWatchHistory();
        renderOaPlayerHistory();
        void oaSyncPlayerProgress().then(() => {
            if (MY_ID && document.getElementById('screen-history')?.classList.contains('active')) renderOaPlayerHistory();
        });
    }
    if (tabName === 'shop') {
        currentShopView = 'catalog';
        switchShopView('catalog');
        setElText('shop-coins', getStats().coins);
    }
}

function goBackFromDetail() {
    if (previousScreen === 'collection') {
        switchTab('collection');
        oaCollection?.returnCard?.focus({ preventScroll: true });
        window.scrollTo(0, oaCollection?.returnY || 0);
    } else if (previousScreen === 'history') switchTab('history');
    else if (previousScreen === 'my') switchTab('my');
    else if (previousScreen === 'home') switchTab('home');
    else if (previousScreen === 'friends') switchTab('friends');
    else switchTab('catalog');
}

function toggleFilters() {
    const w = document.getElementById('filters-wrapper');
    const c = document.getElementById('filter-chevron');
    if (!w) return;
    if (w.classList.contains('filters-collapsed')) {
        w.classList.remove('filters-collapsed');
        if (c) c.style.transform = 'rotate(180deg)';
    } else {
        w.classList.add('filters-collapsed');
        if (c) c.style.transform = 'rotate(0deg)';
    }
}

function resetCatalogFilters() {
    currentFilters = { search: '', genre: '', year: '', status: '', sort: 'popularity' };
    document.getElementById('search-input').value = '';
    const y = document.getElementById('filter-btn-year'); if (y) y.innerHTML = 'Год ⌄';
    const s = document.getElementById('filter-btn-status'); if (s) s.innerHTML = 'Статус ⌄';
    const so = document.getElementById('filter-btn-sort'); if (so) so.innerHTML = 'Сортировка ⌄';
    document.querySelectorAll('#genre-filters .genre-pill').forEach(el => el.classList.remove('active'));
    const all = document.querySelector('#genre-filters .genre-pill');
    if (all) { all.classList.add('active'); all.innerHTML = '<div class="dot"></div>Все'; }
    loadCatalog(true);
}

function openUserFromTop(id) { previousScreen = 'home'; openFriendProfile(id); }
function openUserFromComments(id) { if (!oaRequireAccount()) return; previousScreen = 'detail'; openFriendProfile(id); }

async function oaGetPremiumUserIds(userIds) {
    const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
    if (!supabaseClient || !ids.length) return new Set();
    try {
        const { data, error } = await supabaseClient.from('user_premium').select('user_id').eq('is_active', true).in('user_id', ids);
        if (error) throw error;
        return new Set((data || []).map(row => String(row.user_id)));
    } catch (error) { console.warn('Premium status unavailable:', error); return new Set(); }
}

function oaPremiumIdentityMarkup(isPremium, compact = false) {
    if (!isPremium) return '';
    const moon = '<img class="oa-premium-moon" src="./premium-lightning.svg?v=2" alt="" width="25" height="25">';
    return `<span class="oa-premium-identity${compact ? ' is-compact' : ''}" title="OnikaAnime Premium" aria-label="OnikaAnime Premium">${moon}<span>Premium</span></span>`;
}

function oaSetMyPremium(isPremium) {
    const heading = document.getElementById('tg-name');
    const name = heading?.querySelector('#tg-name-text');
    if (!heading || !name) return;

    // Keep the badge as a fixed sibling immediately before the nickname.
    let badge = heading.querySelector('#oa-my-premium');
    if (!badge) {
        badge = document.createElement('span');
        badge.id = 'oa-my-premium';
        badge.className = 'oa-premium-identity';
        heading.insertBefore(badge, name);
    } else if (badge.nextElementSibling !== name) {
        heading.insertBefore(badge, name);
    }

    badge.hidden = !isPremium;
    if (!isPremium) {
        badge.replaceChildren();
        return;
    }

    badge.title = 'OnikaAnime Premium';
    badge.setAttribute('aria-label', 'OnikaAnime Premium');
    badge.innerHTML = '<img class="oa-premium-moon" src="./premium-lightning.svg?v=2" alt="" width="25" height="25"><span>Premium</span>';
}
function applyTitleToElement(titleEl, titleData) {
    if (!titleEl) return;
    if (!titleData) { titleEl.style.display = 'none'; return; }
    titleEl.style.display = 'inline-flex';
    titleEl.className = 'user-title-display';
    titleEl.removeAttribute('data-title');
    titleEl.style.color = '';
    titleEl.style.border = '';
    titleEl.style.background = '';
    titleEl.style.textShadow = '';
    titleEl.style.webkitTextFillColor = '';
    if (titleData.is_animated) {
        titleEl.className = 'user-title-display animated-title';
        titleEl.setAttribute('data-title', titleData.animation_key || 'gold');
        titleEl.innerHTML = `<span class="title-text">${escapeHTML(titleData.name)}</span>`;
    } else {
        titleEl.style.color = titleData.color || '#fff';
        titleEl.style.borderColor = titleData.color || '#fff';
        titleEl.textContent = titleData.name;
    }
}

function copyMyId() {
    if (MY_PUBLIC_ID == null) { showToast('ID еще не загружен'); return; }
    navigator.clipboard.writeText(MY_PUBLIC_ID.toString()).then(() => showToast('ID скопирован!')).catch(() => showToast('Ошибка копирования'));
}

function shareMyId() {
    if (MY_PUBLIC_ID == null) { showToast('ID еще не загружен'); return; }
    const text = `Добавь меня в друзья на OnikaAnime! Мой ID: ${MY_PUBLIC_ID}`;
    const url = window.location.href;
    if (navigator.share) navigator.share({ title: 'OnikaAnime', text, url }).catch(() => {});
    else navigator.clipboard.writeText(text).then(() => showToast('Текст скопирован!')).catch(() => {});
}

function renderProfileAvatarFrame() {
    const avatar = document.getElementById('tg-avatar');
    const container = avatar?.parentElement;
    if (!container) return;

    let frame = container.querySelector('#user-frame-img');
    if (!ACTIVE_FRAME_URL) {
        frame?.remove();
        return;
    }

    if (!frame) {
        frame = document.createElement('img');
        frame.id = 'user-frame-img';
        frame.className = 'user-frame-overlay';
        frame.alt = '';
        frame.setAttribute('aria-hidden', 'true');
        frame.decoding = 'async';
        frame.draggable = false;
        frame.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none;z-index:5;';
        container.appendChild(frame);
    }

    if (frame.src !== ACTIVE_FRAME_URL) frame.src = ACTIVE_FRAME_URL;
}

async function loadProfileData() {
    const account = MY_ID;
    if (!account) return;
    let stats = getStats();
    if (stats.active_banner_url) ACTIVE_BANNER_URL = stats.active_banner_url;

    if (MY_ID && supabaseClient) {
        try {
            const { data: dbUser } = await supabaseClient.from('users').select(OA_PUBLIC_USER_FIELDS).eq('id', MY_ID).single();
            if (account !== MY_ID) return;
            if (dbUser) {
                MY_PUBLIC_ID = dbUser.public_id;
                const cached = getStats();
                if (!cached.xpSnapshot) {
                    stats.xp = Number(dbUser.xp) || 0;
                    stats.coins = Number(dbUser.coins) || 0;
                    stats.minutesWatched = Number(dbUser.minutes_watched) || 0;
                    stats.episodesWatched = Number(dbUser.episodes_watched) || 0;
                    stats.unlockedAchievements = Array.isArray(dbUser.unlocked_achievements) ? dbUser.unlocked_achievements : [];
                }
                stats.active_banner = dbUser.active_banner;
                stats.active_frame = dbUser.active_frame;
                if (!dbUser.active_banner) { ACTIVE_BANNER_URL = ''; stats.active_banner_url = ''; }

                setElText('my-tg-id', MY_PUBLIC_ID || '...');
                setElText('tg-name-text', dbUser.name || MY_NAME);
                const myPremiumIds = await oaGetPremiumUserIds([account]);
                oaSetMyPremium(myPremiumIds.has(String(account)));

                const avEl = document.getElementById('tg-avatar');
                if (avEl) {
                    const avatarUrl = safeUrl(dbUser.avatar_url || MY_PHOTO_URL);
                    avEl.replaceChildren();
                    if (avatarUrl) {
                        const image = document.createElement('img');
                        image.alt = '';
                        image.decoding = 'async';
                        image.src = avatarUrl;
                        image.style.cssText = 'width:100%;height:100%;object-fit:cover;';
                        avEl.append(image);
                    } else {
                        const initials = document.createElement('span');
                        initials.textContent = (dbUser.name || '?')[0].toUpperCase();
                        avEl.append(initials);
                    }
                }

                ACTIVE_FRAME_URL = '';
                if (dbUser.active_frame) {
                    const { data: frame } = await supabaseClient
                        .from('frames')
                        .select('image_url')
                        .eq('id', dbUser.active_frame)
                        .maybeSingle();
                    if (account !== MY_ID) return;
                    if (frame?.image_url) ACTIVE_FRAME_URL = safeUrl(frame.image_url);
                }
                renderProfileAvatarFrame();

                if (dbUser.active_banner) {
                    stats.active_banner = dbUser.active_banner;
                    const { data: b } = await supabaseClient.from('banners').select('image_url').eq('id', dbUser.active_banner).single();
                    if (b) { ACTIVE_BANNER_URL = safeUrl(b.image_url); stats.active_banner_url = ACTIVE_BANNER_URL; }
                }

                if (dbUser.active_title) {
                    const { data: t } = await supabaseClient.from('titles').select('*').eq('id', dbUser.active_title).single();
                    if (t) { ACTIVE_TITLE_DATA = t; stats.active_title = t.id; }
                } else { ACTIVE_TITLE_DATA = null; stats.active_title = null; }

                if (dbUser.active_effect) {
                    const { data: e } = await supabaseClient.from('effects').select('*').eq('id', dbUser.active_effect).single();
                    if (e) { ACTIVE_EFFECT_CSS = e.css_class; stats.active_effect = e.id; }
                } else { ACTIVE_EFFECT_CSS = ''; stats.active_effect = null; }

                const nameContainer = document.getElementById('tg-name');
                const oldBadge = document.getElementById('user-badge-img');
                
                if (dbUser.active_badge) {
                    const { data: bd } = await supabaseClient.from('badges').select('image_url').eq('id', dbUser.active_badge).single();
                    const safeBadge = bd ? safeUrl(bd.image_url) : '';
                    
                    if (safeBadge) {
                        ACTIVE_BADGE_URL = safeBadge;
                        stats.active_badge = dbUser.active_badge;
                        if (oldBadge) oldBadge.remove();
                        
                        if (nameContainer) {
                            const newBadge = document.createElement('img');
                            newBadge.id = 'user-badge-img';
                            newBadge.className = 'user-badge-icon';
                            newBadge.src = safeBadge;
                            newBadge.style.cssText = 'width: 24px; height: 24px; object-fit: contain; display: inline-block; margin-left: 8px;';
                            nameContainer.appendChild(newBadge); 
                        }
                    }
                } else {
                    ACTIVE_BADGE_URL = '';
                    stats.active_badge = null;
                    if (oldBadge) oldBadge.remove();
                }

                if (account !== MY_ID) return;
                const latest = getStats();
                if (latest.xpSnapshot) for (const key of OA_XP_FIELDS) stats[key] = latest[key];
                saveStats(stats);
            }
        } catch (e) { console.error(e); }
    }

    if (account !== MY_ID) return;
    oaRenderXP(getStats());
    if (account) {
        await oaXPCall('oa_xp_me').catch(() => {});
        void oaFlushXP();
    }
    if (account !== MY_ID) return;

    const bEl = document.getElementById('profile-banner');
    if (bEl) bEl.style.backgroundImage = ACTIVE_BANNER_URL ? `url('${ACTIVE_BANNER_URL}')` : 'linear-gradient(180deg, #2a2a3e 0%, #14141f 100%)';

    renderEffectParticles(document.getElementById('particle-effect-container'), ACTIVE_EFFECT_CSS);

    const tCont = document.getElementById('user-title-container'), tEl = document.getElementById('user-active-title');
    if (ACTIVE_TITLE_DATA) { tCont.style.display = 'block'; applyTitleToElement(tEl, ACTIVE_TITLE_DATA); }
    else tCont.style.display = 'none';

    const friendIdEl = document.getElementById('my-friend-id');
    if (friendIdEl && MY_PUBLIC_ID) friendIdEl.textContent = MY_PUBLIC_ID;

    loadProfileStats(null, false);
    loadGenreChart(MY_ID, false);
}

async function loadProfileStats(userId = null, isFriend = false) {
    const targetId = userId || MY_ID;
    if (!supabaseClient || !targetId) return;
    const prefix = isFriend ? 'friend-' : '';

    try {
        const { data: lists, error } = await supabaseClient.from('user_lists').select('status').eq('user_id', targetId);
        if (error) throw error;

        const counts = { watching: 0, planned: 0, completed: 0, dropped: 0, favorite: 0 };
        (lists || []).forEach(item => { if (counts[item.status] !== undefined) counts[item.status]++; });

        const el = (id) => document.getElementById(prefix + id);
        if (el('stat-watching')) el('stat-watching').textContent = counts.watching;
        if (el('stat-planned')) el('stat-planned').textContent = counts.planned;
        if (el('stat-completed')) el('stat-completed').textContent = counts.completed;
        if (el('stat-favorite')) el('stat-favorite').textContent = counts.favorite;
        if (el('stat-dropped')) el('stat-dropped').textContent = counts.dropped;

        // The database is the source of truth for watch time on every device.
        const { data: profileStats, error: profileStatsError } = await supabaseClient
            .from('users').select('minutes_watched').eq('id', targetId).single();
        if (profileStatsError) throw profileStatsError;
        const minutes = Number(profileStats?.minutes_watched) || 0;

        const totalHours = Math.floor(minutes / 60);
        const days = Math.floor(totalHours / 24);
        const hours = totalHours % 24;
        if (el('stat-total-time')) el('stat-total-time').textContent = `~ ${days} дн. ${hours} ч.`;

        const total = counts.watching + counts.planned + counts.completed + counts.dropped + counts.favorite;
        const donut = el('donut-chart');
        if (!donut) return;

        if (total === 0) { donut.style.background = 'conic-gradient(#2a2a3e 0% 100%)'; return; }

        const pWatching = (counts.watching / total) * 100;
        const pPlanned = (counts.planned / total) * 100;
        const pCompleted = (counts.completed / total) * 100;
        const pDropped = (counts.dropped / total) * 100;
        const pFavorite = (counts.favorite / total) * 100;

        let acc = 0;
        const stops = [];
        if (counts.completed > 0) { stops.push(`#5b5bff ${acc}% ${acc + pCompleted}%`); acc += pCompleted; }
        if (counts.watching > 0) { stops.push(`#6b8e23 ${acc}% ${acc + pWatching}%`); acc += pWatching; }
        if (counts.planned > 0) { stops.push(`#5959ff ${acc}% ${acc + pPlanned}%`); acc += pPlanned; }
        if (counts.favorite > 0) { stops.push(`#ff69b4 ${acc}% ${acc + pFavorite}%`); acc += pFavorite; }
        if (counts.dropped > 0) { stops.push(`#e74c3c ${acc}% ${acc + pDropped}%`); acc += pDropped; }

        donut.style.background = `conic-gradient(${stops.join(', ')})`;
    } catch (e) { console.error('Ошибка загрузки статистики:', e); }
}

async function loadGenreChart(userId, isFriend) {
    const containerId = isFriend ? 'friend-genre-chart-container' : 'genre-chart-container';
    const container = document.getElementById(containerId);
    if (!container || !supabaseClient || !userId) return;

    const setState = (state, message) => {
        container.classList.remove('is-loading', 'is-empty', 'is-error');
        if (state) container.classList.add(state);
        container.replaceChildren();
        if (message) {
            const note = document.createElement('div');
            note.className = 'oa-genre-empty';
            note.textContent = message;
            container.append(note);
        }
    };
    const normalizeGenre = value => {
        if (typeof value === 'string') return value.trim();
        if (!value || typeof value !== 'object') return '';
        return String(value.russian || value.name || value.title || value.name_ru || value.name_en || '').trim();
    };
    const normalizeGenres = values => [...new Set((Array.isArray(values) ? values : [])
        .map(normalizeGenre).filter(Boolean))];

    setState('is-loading', 'Анализирую список аниме…');
    try {
        const { data: lists, error: listsError } = await supabaseClient
            .from('user_lists')
            .select('anime_id')
            .eq('user_id', userId);
        if (listsError) throw listsError;
        if (!lists?.length) {
            setState('is-empty', 'В списке пока нет аниме для анализа жанров.');
            return;
        }

        const ids = [...new Set(lists.map(row => String(row.anime_id ?? '').trim()).filter(Boolean))];
        const normalizedIds = ids.map(id => id.replace(/^shikimori_/, '')).filter(id => /^[1-9]\d*$/.test(id));
        if (!normalizedIds.length) {
            setState('is-empty', 'Для этих записей пока нет данных о жанрах.');
            return;
        }

        const cacheMap = await getCachedAnimeBatch(normalizedIds);
        const genreByAnime = new Map();
        for (const id of normalizedIds) {
            const cached = cacheMap.get(id);
            const genres = normalizeGenres(cached?.genres);
            if (genres.length) genreByAnime.set(id, genres);
        }

        const missingIds = normalizedIds.filter(id => !genreByAnime.has(id)).slice(0, 50);
        const fetched = await Promise.all(missingIds.map(async id => {
            try {
                let anime = await API.getDetails('shikimori_' + id);
                let genres = normalizeGenres(anime?.genres);
                if (!genres.length) {
                    const detail = await API_Shikimori.request('/animes/' + encodeURIComponent(id));
                    genres = normalizeGenres(detail?.genres);
                }
                return { id, genres };
            } catch (error) {
                if (error?.name === 'AbortError') throw error;
                console.warn('Не удалось получить жанры аниме', id, error);
                return { id, genres: [] };
            }
        }));
        fetched.forEach(item => {
            if (item.genres.length) genreByAnime.set(item.id, item.genres);
        });

        const counts = new Map();
        genreByAnime.forEach(genres => {
            // Один и тот же жанр от одного тайтла учитываем только один раз.
            genres.forEach(genre => counts.set(genre, (counts.get(genre) || 0) + 1));
        });
        const sortedGenres = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
        if (!sortedGenres.length) {
            setState('is-empty', 'Не удалось получить жанры из каталога. Попробуйте обновить профиль позже.');
            return;
        }

        container.classList.remove('is-loading', 'is-empty', 'is-error');
        container.replaceChildren();
        const ruMap = {
            'Slice of Life': 'Повседневность', 'Sci-Fi': 'Фантастика', 'Action': 'Экшен',
            'Romance': 'Романтика', 'Comedy': 'Комедия', 'Fantasy': 'Фэнтези',
            'Drama': 'Драма', 'Adventure': 'Приключения', 'Mystery': 'Детектив',
            'Thriller': 'Триллер', 'Horror': 'Ужасы'
        };
        const maxCount = sortedGenres[0][1];
        for (const [genre, count] of sortedGenres) {
            const column = document.createElement('div');
            column.className = 'oa-genre-column';
            const label = document.createElement('div');
            label.className = 'oa-genre-label';
            label.textContent = ruMap[genre] || genre;
            const bar = document.createElement('div');
            bar.className = 'oa-genre-bar';
            bar.setAttribute('role', 'meter');
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', String(maxCount));
            bar.setAttribute('aria-valuenow', String(count));
            bar.setAttribute('aria-label', (ruMap[genre] || genre) + ': ' + count);
            const fill = document.createElement('span');
            fill.className = 'oa-genre-fill';
            fill.style.width = Math.max(4, (count / maxCount) * 100) + '%';
            bar.append(fill);
            const countLabel = document.createElement('span');
            countLabel.className = 'oa-genre-count';
            countLabel.textContent = String(count);
            column.append(label, bar, countLabel);
            container.append(column);
        }
    } catch (error) {
        console.error('Ошибка графика жанров:', error);
        setState('is-error', 'Не удалось загрузить жанры. Попробуйте позже.');
    }
}

async function uploadAvatar(event) {
    const file = event.target.files[0];
    if (!file) return;

    if (!supabaseClient) { showToast('Сервис недоступен'); return; }
    if (!MY_ID) { showToast('Сначала войдите в аккаунт'); return; }
    if (file.size > 5 * 1024 * 1024) { showToast('Файл слишком большой (макс. 5 МБ)'); event.target.value = ''; return; }
    if (!file.type.startsWith('image/')) { showToast('Пожалуйста, выберите изображение'); return; }

    showToast('Обработка фото...');

    try {
        const processedFile = await new Promise((resolve, reject) => {
            const img = new Image();
            const url = URL.createObjectURL(file);
            img.onload = () => {
                URL.revokeObjectURL(url);
                const canvas = document.createElement('canvas');
                const MAX_SIZE = 500;
                let width = img.width;
                let height = img.height;

                if (width > height) {
                    if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; }
                } else {
                    if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; }
                }

                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);

                canvas.toBlob((blob) => {
                    if (!blob) return reject(new Error('Ошибка сжатия'));
                    resolve(new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
                }, 'image/jpeg', 0.85);
            };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Не удалось прочитать изображение')); };
            img.src = url;
        });

        showToast('Загрузка на сервер...');

        const fileName = `${MY_ID}_${Date.now()}.jpg`;
        const { error: uploadError } = await supabaseClient.storage
            .from('avatars')
            .upload(fileName, processedFile, { cacheControl: '3600', upsert: true, contentType: 'image/jpeg' });

        if (uploadError) throw new Error(uploadError.message);

        const { data: { publicUrl } } = supabaseClient.storage.from('avatars').getPublicUrl(fileName);
        const { error: dbError } = await supabaseClient.from('users').update({ avatar_url: publicUrl }).eq('id', MY_ID);
        if (dbError) throw dbError;

        let s = getStats(); s.avatar_url = publicUrl; saveStats(s);

        const avatarEl = document.getElementById('tg-avatar');
        const safeAvatarUrl = safeUrl(publicUrl);
        if (!safeAvatarUrl) throw new Error('Некорректная ссылка на аватар');
        if (avatarEl) {
            const avatarImage = document.createElement('img');
            avatarImage.alt = '';
            avatarImage.decoding = 'async';
            avatarImage.style.cssText = 'width:100%;height:100%;object-fit:cover;';
            avatarImage.src = safeAvatarUrl;
            avatarEl.replaceChildren(avatarImage);
        }

        MY_PHOTO_URL = publicUrl;
        oaSettingsInit();
        showToast('Аватарка обновлена!');
    } catch (error) {
        console.error('Avatar Upload Error:', error);
        showToast('Ошибка: ' + (error.message || 'неизвестная ошибка'));
    } finally {
        event.target.value = '';
    }
}

function renderEffectParticles(container, effectClass) {
    if (!container) return;
    container.innerHTML = '';
    container.className = 'effect-container';
    if (!effectClass) return;
    container.classList.add(effectClass);
    const count = effectClass === 'effect-matrix' ? 50 : 30;
    const animMap = { 'effect-sparks': 'riseUp', 'effect-sakura': 'fallDown', 'effect-stars': 'twinkle', 'effect-snow': 'snowFall', 'effect-bubbles': 'bubbleUp', 'effect-leaves': 'leafFall', 'effect-matrix': 'matrixFall', 'effect-fire': 'fireRise' };
    const animName = animMap[effectClass] || 'riseUp';
    for (let i = 0; i < count; i++) {
        const span = document.createElement('span');
        const size = effectClass === 'effect-matrix' ? 2 : Math.random() * 4 + 2;
        span.style.left = `${Math.random() * 100}%`;
        span.style.width = `${size}px`;
        span.style.height = effectClass === 'effect-matrix' ? '15px' : `${size}px`;
        span.style.animationName = animName;
        span.style.animationDuration = `${Math.random() * 3 + 2}s`;
        span.style.animationDelay = `${Math.random() * 5}s`;
        container.appendChild(span);
    }
}

// ==========================================
// 6. ПРЕДПРОСМОТР
// ==========================================
function startPreview(type, item, isOwned = false) {
    if (isPreviewMode || !item) return;
    previewReturnShopView = currentShopView;
    isPreviewMode = true;
    previewItem = { type, item, isOwned: isOwned === true };
    savedStats = JSON.parse(JSON.stringify(getStats()));
    savedStats._active_banner_url = ACTIVE_BANNER_URL;
    savedStats._active_title_data = ACTIVE_TITLE_DATA;
    savedStats._active_effect_css = ACTIVE_EFFECT_CSS;
    savedStats._active_badge_url = ACTIVE_BADGE_URL;
    savedStats._active_frame_url = ACTIVE_FRAME_URL;

    if (type === 'banner') ACTIVE_BANNER_URL = safeUrl(item.image_url);
    else if (type === 'frame') ACTIVE_FRAME_URL = safeUrl(item.image_url);
    else if (type === 'title') ACTIVE_TITLE_DATA = item;
    else if (type === 'effect') ACTIVE_EFFECT_CSS = item.css_class;
    else if (type === 'badge') ACTIVE_BADGE_URL = safeUrl(item.image_url);

    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById('screen-preview')?.classList.add('active');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    renderPreviewCard();

    const bar = document.getElementById('previewBar');
    const btn = document.getElementById('preview-btn-buy');
    btn?.removeAttribute('hidden');
    if (!bar || !btn) return;
    const stats = getStats();
    const activeFieldByType = {
        banner: 'active_banner',
        title: 'active_title',
        frame: 'active_frame',
        effect: 'active_effect',
        badge: 'active_badge'
    };
    const activeLabelByType = {
        banner: 'Установлен',
        title: 'Надет',
        frame: 'Надета',
        effect: 'Активен',
        badge: 'Активен'
    };
    const activeField = activeFieldByType[type];
    const isActiveOwnedItem = isOwned === true &&
        activeField &&
        String(stats[activeField] ?? '') === String(item.id);
    btn.textContent = isActiveOwnedItem
        ? activeLabelByType[type]
        : isOwned === true
            ? 'Надеть'
            : Number(item.price || 0) === 0
                ? 'Получить'
                : `Купить и надеть · ${item.price}`;
    btn.disabled = Boolean(isActiveOwnedItem);
    btn.style.opacity = isActiveOwnedItem
        ? '0.65'
        : (isOwned !== true && Number(stats.coins || 0) < Number(item.price || 0) ? '0.5' : '1');
    bar.classList.add('active');
}

function startPreviewById(type, cacheKey, isOwned = false) {
    const item = window._previewCache[cacheKey];
    if (!item) return;
    startPreview(type, item, isOwned);
}

function renderPreviewCard() {
    const stats = getStats();
    const bannerEl = document.getElementById('preview-banner');
    if (bannerEl) bannerEl.style.backgroundImage = ACTIVE_BANNER_URL ? `url('${ACTIVE_BANNER_URL}')` : 'linear-gradient(180deg, #2a2a3e 0%, #14141f 100%)';

    const avatarEl = document.getElementById('preview-avatar');
    if (avatarEl) {
        const avatarUrl = safeUrl(stats.avatar_url || MY_PHOTO_URL);
        avatarEl.replaceChildren();
        if (avatarUrl) {
            const image = document.createElement('img');
            image.alt = '';
            image.decoding = 'async';
            image.src = avatarUrl;
            image.style.cssText = 'width:100%;height:100%;object-fit:cover;';
            avatarEl.append(image);
        } else {
            const initials = document.createElement('span');
            initials.textContent = (MY_NAME || '?')[0].toUpperCase();
            avatarEl.append(initials);
        }
    }
    setElText('preview-name', MY_NAME || 'Гость');
    const previewTypeNames = { banner: 'БАННЕР ПРОФИЛЯ', title: 'ТИТУЛ', frame: 'РАМКА АВАТАРА', effect: 'ЭФФЕКТ', badge: 'ЗНАЧОК' };
    const selectedPreviewItem = previewItem?.item;
    setElText('preview-item-type', previewTypeNames[previewItem?.type] || 'ПРЕДПРОСМОТР');
    setElText('preview-item-name', selectedPreviewItem?.name || selectedPreviewItem?.title || 'Твой профиль');
    setElText('preview-item-description', selectedPreviewItem?.description || 'Посмотри, как выбранное оформление будет смотреться в твоём профиле.');

    const badgeEl = document.getElementById('preview-badge-img');
    if (badgeEl) {
        if (ACTIVE_BADGE_URL) { badgeEl.src = ACTIVE_BADGE_URL; badgeEl.style.display = 'block'; }
        else badgeEl.style.display = 'none';
    }

    const titleContainer = document.getElementById('preview-title-container');
    const titleEl = document.getElementById('preview-active-title');
    if (titleContainer && titleEl) {
        if (ACTIVE_TITLE_DATA) { titleContainer.style.display = 'block'; applyTitleToElement(titleEl, ACTIVE_TITLE_DATA); }
        else titleContainer.style.display = 'none';
    }
    const frameWrap = document.getElementById('preview-avatar-wrap');
    if (frameWrap) { let frame = frameWrap.querySelector('.oa-preview-frame'); if (ACTIVE_FRAME_URL) { if (!frame) { frame = document.createElement('img'); frame.className = 'oa-preview-frame'; frame.alt = ''; frame.setAttribute('aria-hidden','true'); frameWrap.append(frame); } frame.src = ACTIVE_FRAME_URL; } else frame?.remove(); }
    renderEffectParticles(document.getElementById('preview-particle-container'), ACTIVE_EFFECT_CSS);
}

function cancelPreview() {
    if (!isPreviewMode) return;
    if (savedStats) {
        ACTIVE_BANNER_URL = savedStats._active_banner_url || '';
        ACTIVE_TITLE_DATA = savedStats._active_title_data || null;
        ACTIVE_EFFECT_CSS = savedStats._active_effect_css || '';
        ACTIVE_BADGE_URL = savedStats._active_badge_url || '';
        ACTIVE_FRAME_URL = savedStats._active_frame_url || '';
    }
    isPreviewMode = false;
    previewItem = null;
    savedStats = null;
    document.getElementById('previewBar')?.classList.remove('active');
    switchTab('shop');
    switchShopView(previewReturnShopView);
}

async function executePreview() {
    if (!isPreviewMode || !previewItem) return;
    const { type, item, isOwned = false } = previewItem;
    const stats = getStats();
    const activeFieldByType = {
        banner: 'active_banner',
        title: 'active_title',
        frame: 'active_frame',
        effect: 'active_effect',
        badge: 'active_badge'
    };
    const isActiveOwnedItem = isOwned === true &&
        activeFieldByType[type] &&
        String(stats[activeFieldByType[type]] ?? '') === String(item.id);
    if (isActiveOwnedItem) return;
    if (isOwned !== true && Number(stats.coins || 0) < Number(item.price || 0)) {
        showToast('Недостаточно монет!');
        return;
    }

    document.getElementById('previewBar')?.classList.remove('active');
    document.getElementById('preview-btn-buy')?.removeAttribute('hidden');
    isPreviewMode = false;
    previewItem = null;

    if (isOwned === true) {
        const equipOwnedItem = {
            banner: () => applyBanner(item.id, false),
            title: () => applyTitle(item.id),
            frame: () => applyFrame(item.id),
            effect: () => applyEffect(item.id),
            badge: () => applyBadge(item.id)
        }[type];
        if (!equipOwnedItem) {
            showToast('Неизвестный тип предмета');
            return;
        }
        await equipOwnedItem();
    } else if (type === 'banner') {
        await buyBanner(item.id, item.price);
    } else {
        await buyItem(type, item.id, item.price);
    }

    savedStats = null;
    switchTab('shop');
    switchShopView('inventory');
    await loadProfileData();
}

// ==========================================
// 7. МАГАЗИН
// ==========================================
function switchShopView(view) {
    currentShopView = view;
    document.getElementById('btn-shop-catalog').classList.toggle('active', view === 'catalog');
    document.getElementById('btn-shop-inventory').classList.toggle('active', view === 'inventory');
    setElText('oa-shop-section-name', view === 'inventory' ? 'Твоя коллекция' : 'Витрина');
    setElText('oa-shop-section-hint', view === 'inventory' ? 'Предметы, которые уже у тебя есть' : 'Выбери предмет, чтобы посмотреть его');
    renderShopTab(currentShopTab);
    setElText('shop-coins', getStats().coins);
}

function switchShopTab(tabName, element) {
    currentShopTab = tabName;
    const shopCategoryNames = { banners: 'Баннеры', titles: 'Титулы', frames: 'Рамки', effects: 'Эффекты', badges: 'Значки' };
    setElText('oa-shop-section-name', shopCategoryNames[tabName] || 'Витрина');
    setElText('oa-shop-section-hint', currentShopView === 'inventory' ? 'Предметы, которые уже у тебя есть' : 'Выбери предмет, чтобы посмотреть его');
    document.querySelectorAll('.shop-tab').forEach(el => el.classList.remove('active'));
    if (element) element.classList.add('active');
    renderShopTab(tabName);
}

function renderShopTab(tabName) {
    const container = document.getElementById('shop-items-container');
    if (!container) return;
    container.innerHTML = Skeletons.shopItems(4);
    if (tabName === 'banners') renderBannersInShop(container);
    else if (tabName === 'titles') renderTitlesInShop(container);
    else if (tabName === 'frames') renderFramesInShop(container);
    else if (tabName === 'effects') renderEffectsInShop(container);
    else if (tabName === 'badges') renderBadgesInShop(container);
}

function shopPriceMarkup(price) {
    if (price === null || price === undefined || price === '') return '<span class="shop-price">Цена уточняется</span>';
    const amount = Number(price);
    if (!Number.isFinite(amount) || amount < 0) return '<span class="shop-price">Цена уточняется</span>';
    return `<span class="shop-price"><svg aria-hidden="true"><use href="#oa-shop-coins"></use></svg>${amount.toLocaleString('ru-RU')}</span>`;
}

async function renderBannersInShop(container) {
    if (!supabaseClient) { container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888;">Сервис недоступен</div>'; return; }
    try {
        const { data: banners } = await supabaseClient.from('banners').select('*');
        const { data: owned } = await supabaseClient.from('user_banners').select('banner_id').eq('user_id', MY_ID);
        const ownedIds = new Set((owned || []).map(o => String(o.banner_id)));
        if (currentShopTab !== 'banners') return;

        let stats = getStats();
        let itemsToShow = banners || [];
        if (currentShopView === 'inventory') itemsToShow = itemsToShow.filter(b => ownedIds.has(String(b.id)));

        let html = '';
        const rarities = [
            { key: 'common', name: 'Обычные', color: '#ccc', class: 'common' },
            { key: 'rare', name: 'Редкие', color: '#00d2ff', class: 'rare' },
            { key: 'epic', name: 'Эпические', color: '#4a4aff', class: 'epic' },
            { key: 'legendary', name: 'Легендарные', color: '#ffd700', class: 'legendary' }
        ];
        rarities.forEach(rarity => {
            const list = itemsToShow.filter(b => (b.rarity || 'common') === rarity.key);
            if (list.length === 0) return;
            html += `<div class="shop-category-header ${rarity.class}"><span style="color: ${rarity.color};">●</span> ${rarity.name}<span class="count">${list.length}</span></div>`;
            list.forEach(b => {
                const bannerId = Number(b.id);
                if (!Number.isSafeInteger(bannerId) || bannerId <= 0) return;
                const isActive = String(stats.active_banner ?? '') === String(bannerId);
                const isOwned = ownedIds.has(String(bannerId));
                let btnHtml = isActive
                    ? `<div style="font-size:12px; color:#2ecc71; font-weight:bold; margin-top:5px;">Установлен</div>`
                    : isOwned
                        ? `<button type="button" class="ripple-btn" aria-label="Надеть баннер ${escapeHTML(b.name)}" onclick="event.stopPropagation(); applyBanner(${bannerId});" style="margin-top:5px; background:rgba(255,215,0,0.12); border:1px solid rgba(255,215,0,0.25); color:#ffd700; padding:6px 10px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Надеть</button>`
                        : `<div style="font-size:12px; color:#5b5bff; font-weight:bold; margin-top:5px;">${b.price !== null && b.price !== undefined && Number(b.price) === 0 ? '<span class="shop-free">Получить</span>' : shopPriceMarkup(b.price)}</div>`;
                if (isActive && currentShopView === 'inventory') btnHtml += `<button onclick="event.stopPropagation(); resetBanner();" class="ripple-btn" style="margin-top:5px; background:rgba(255,45,120,0.1); border:1px solid rgba(255,45,120,0.3); color:#ff2d78; padding:4px 8px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Снять</button>`;
                const key = cachePreviewItem(b);
                html += `<div class="shop-item" onclick="startPreviewById('banner', '${key}', ${isOwned})"><div class="shop-img" style="background-image: url('${safeUrl(b.image_url)}')"></div><div class="shop-info"><div class="shop-name">${escapeHTML(b.name)}</div>${btnHtml}</div></div>`;
            });
        });
        container.innerHTML = html || `<div style="grid-column: 1/-1; text-align: center; color: #888;">${currentShopView === 'inventory' ? 'В инвентаре пусто' : 'Пока нет баннеров'}</div>`;
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #ff4444;">Ошибка загрузки</div>';
    }
}

async function renderTitlesInShop(container) {
    if (!supabaseClient) { container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888;">Сервис недоступен</div>'; return; }
    try {
        const { data: items } = await supabaseClient.from('titles').select('*');
        const { data: owned } = await supabaseClient.from('user_inventory').select('item_id').eq('user_id', MY_ID).eq('item_type', 'title');
        const ownedIds = new Set((owned || []).map(o => String(o.item_id)));
        if (currentShopTab !== 'titles') return;

        let stats = getStats();
        let itemsToShow = items || [];
        if (currentShopView === 'inventory') itemsToShow = itemsToShow.filter(t => ownedIds.has(String(t.id)));

        let html = '';
        itemsToShow.forEach(t => {
            const isActive = String(stats.active_title) === String(t.id);
            const isOwned = ownedIds.has(String(t.id));
            let btnHtml = isActive
                ? `<div style="font-size:12px; color:#2ecc71; font-weight:bold; margin-top:5px;">Надет</div>`
                : isOwned
                    ? `<button type="button" class="ripple-btn" aria-label="Надеть титул ${escapeHTML(t.name)}" onclick="event.stopPropagation(); applyTitle(${Number(t.id)});" style="margin-top:5px; background:rgba(255,215,0,0.12); border:1px solid rgba(255,215,0,0.25); color:#ffd700; padding:6px 10px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Надеть</button>`
                    : `<div style="font-size:12px; color:#5b5bff; font-weight:bold; margin-top:5px;">${shopPriceMarkup(t.price)}</div>`;
            if (isActive && currentShopView === 'inventory') btnHtml += `<button onclick="event.stopPropagation(); resetTitle();" class="ripple-btn" style="margin-top:5px; background:rgba(255,45,120,0.1); border:1px solid rgba(255,45,120,0.3); color:#ff2d78; padding:4px 8px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Снять</button>`;
            const titleHtml = t.is_animated
                ? `<div class="user-title-display animated-title" data-title="${escapeHTML(t.animation_key || 'gold')}" style="position:relative; font-size:11px; padding: 3px 10px;"><span class="title-text">${escapeHTML(t.name)}</span></div>`
                : `<div class="user-title-display" style="color:${escapeHTML(t.color)}; border-color:${escapeHTML(t.color)}; font-size:11px; padding: 3px 10px;">${escapeHTML(t.name)}</div>`;
            const key = cachePreviewItem(t);
            html += `<div class="shop-item" onclick="startPreviewById('title', '${key}', ${isOwned})"><div class="shop-img" style="background: #111; display:flex; align-items:center; justify-content:center; padding: 10px; box-sizing: border-box; overflow: hidden;">${titleHtml}</div><div class="shop-info"><div class="shop-name">${escapeHTML(t.name)}${t.is_animated ? ' *' : ''}</div>${btnHtml}</div></div>`;
        });
        container.innerHTML = html || `<div style="grid-column: 1/-1; text-align: center; color: #888;">${currentShopView === 'inventory' ? 'В инвентаре пусто' : 'Пока нет титулов'}</div>`;
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #ff4444;">Ошибка загрузки</div>';
    }
}

async function renderFramesInShop(container) {
    if (!supabaseClient) { container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888;">Сервис недоступен</div>'; return; }
    try {
        const { data: items } = await supabaseClient.from('frames').select('*');
        const { data: owned } = await supabaseClient.from('user_inventory').select('item_id').eq('user_id', MY_ID).eq('item_type', 'frame');
        const ownedIds = new Set((owned || []).map(o => String(o.item_id)));
        if (currentShopTab !== 'frames') return;

        let stats = getStats();
        let itemsToShow = items || [];
        if (currentShopView === 'inventory') itemsToShow = itemsToShow.filter(f => ownedIds.has(String(f.id)));

        let html = '';
        itemsToShow.forEach(f => {
            const isActive = String(stats.active_frame) === String(f.id);
            const isOwned = ownedIds.has(String(f.id));
            let btnHtml = isActive
                ? `<div style="font-size:12px; color:#2ecc71; font-weight:bold; margin-top:5px;">Надета</div>`
                : isOwned
                    ? `<button type="button" class="ripple-btn" aria-label="Надеть рамку ${escapeHTML(f.name)}" onclick="event.stopPropagation(); applyFrame(${Number(f.id)});" style="margin-top:5px; background:rgba(255,215,0,0.12); border:1px solid rgba(255,215,0,0.25); color:#ffd700; padding:6px 10px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Надеть</button>`
                    : `<div style="font-size:12px; color:#5b5bff; font-weight:bold; margin-top:5px;">${shopPriceMarkup(f.price)}</div>`;
            if (isActive && currentShopView === 'inventory') btnHtml += `<button onclick="event.stopPropagation(); applyFrame(null);" class="ripple-btn" style="margin-top:5px; background:rgba(255,45,120,0.1); border:1px solid rgba(255,45,120,0.3); color:#ff2d78; padding:4px 8px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Снять</button>`;
            const key = cachePreviewItem(f);
            html += `<div class="shop-item" onclick="startPreviewById('frame', '${key}', ${isOwned})"><div class="shop-img" style="background-image: url('${safeUrl(f.image_url)}')"></div><div class="shop-info"><div class="shop-name">${escapeHTML(f.name)}</div>${btnHtml}</div></div>`;
        });
        container.innerHTML = html || `<div style="grid-column: 1/-1; text-align: center; color: #888;">${currentShopView === 'inventory' ? 'В инвентаре пусто' : 'Пока нет рамок'}</div>`;
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #ff4444;">Ошибка загрузки</div>';
    }
}

async function renderEffectsInShop(container) {
    if (!supabaseClient) { container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888;">Сервис недоступен</div>'; return; }
    try {
        const { data: items } = await supabaseClient.from('effects').select('*');
        const { data: owned } = await supabaseClient.from('user_inventory').select('item_id').eq('user_id', MY_ID).eq('item_type', 'effect');
        const ownedIds = new Set((owned || []).map(o => String(o.item_id)));
        if (currentShopTab !== 'effects') return;

        let stats = getStats();
        let itemsToShow = items || [];
        if (currentShopView === 'inventory') itemsToShow = itemsToShow.filter(e => ownedIds.has(String(e.id)));

        let html = '';
        itemsToShow.forEach(e => {
            const isActive = String(stats.active_effect) === String(e.id);
            const isOwned = ownedIds.has(String(e.id));
            let btnHtml = isActive
                ? `<div style="font-size:12px; color:#2ecc71; font-weight:bold; margin-top:5px;">Активен</div>`
                : isOwned
                    ? `<button type="button" class="ripple-btn" aria-label="Надеть эффект ${escapeHTML(e.name)}" onclick="event.stopPropagation(); applyEffect(${Number(e.id)});" style="margin-top:5px; background:rgba(255,215,0,0.12); border:1px solid rgba(255,215,0,0.25); color:#ffd700; padding:6px 10px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Надеть</button>`
                    : `<div style="font-size:12px; color:#5b5bff; font-weight:bold; margin-top:5px;">${shopPriceMarkup(e.price)}</div>`;
            if (isActive && currentShopView === 'inventory') btnHtml += `<button onclick="event.stopPropagation(); resetEffect();" class="ripple-btn" style="margin-top:5px; background:rgba(255,45,120,0.1); border:1px solid rgba(255,45,120,0.3); color:#ff2d78; padding:4px 8px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Снять</button>`;
            const key = cachePreviewItem(e);
            html += `<div class="shop-item" onclick="startPreviewById('effect', '${key}', ${isOwned})"><div class="shop-img ${e.css_class}" style="background: #111; display:flex; align-items:center; justify-content:center;"><div class="avatar" style="width:40px; height:40px; font-size:12px; background:#333; border:1px solid #555;">AA</div></div><div class="shop-info"><div class="shop-name">${escapeHTML(e.name)}</div>${btnHtml}</div></div>`;
        });
        container.innerHTML = html || `<div style="grid-column: 1/-1; text-align: center; color: #888;">${currentShopView === 'inventory' ? 'В инвентаре пусто' : 'Пока нет эффектов'}</div>`;
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #ff4444;">Ошибка загрузки</div>';
    }
}

async function renderBadgesInShop(container) {
    if (!supabaseClient) { container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #888;">Сервис недоступен</div>'; return; }
    try {
        const { data: items } = await supabaseClient.from('badges').select('*');
        const { data: owned } = await supabaseClient.from('user_inventory').select('item_id').eq('user_id', MY_ID).eq('item_type', 'badge');
        const ownedIds = new Set((owned || []).map(o => String(o.item_id)));
        if (currentShopTab !== 'badges') return;

        let stats = getStats();
        let itemsToShow = items || [];
        if (currentShopView === 'inventory') itemsToShow = itemsToShow.filter(b => ownedIds.has(String(b.id)));

        let html = '';
        const rarities = [
            { key: 'common', name: 'Обычные', color: '#ccc', class: 'common' },
            { key: 'rare', name: 'Редкие', color: '#00d2ff', class: 'rare' },
            { key: 'epic', name: 'Эпические', color: '#4a4aff', class: 'epic' },
            { key: 'legendary', name: 'Легендарные', color: '#ffd700', class: 'legendary' }
        ];
        rarities.forEach(rarity => {
            const list = itemsToShow.filter(b => (b.rarity || 'common') === rarity.key);
            if (list.length === 0) return;
            html += `<div class="shop-category-header ${rarity.class}"><span style="color: ${rarity.color};">●</span> ${rarity.name}<span class="count">${list.length}</span></div>`;
            list.forEach(b => {
                const isActive = String(stats.active_badge) === String(b.id);
                const isOwned = ownedIds.has(String(b.id));
                let btnHtml = isActive
                    ? `<div style="font-size:12px; color:#2ecc71; font-weight:bold; margin-top:5px;">Активен</div>`
                    : isOwned
                        ? `<button type="button" class="ripple-btn" aria-label="Надеть значок ${escapeHTML(b.name)}" onclick="event.stopPropagation(); applyBadge(${Number(b.id)});" style="margin-top:5px; background:rgba(255,215,0,0.12); border:1px solid rgba(255,215,0,0.25); color:#ffd700; padding:6px 10px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Надеть</button>`
                        : `<div style="font-size:12px; color:#5b5bff; font-weight:bold; margin-top:5px;">${shopPriceMarkup(b.price)}</div>`;
                if (isActive && currentShopView === 'inventory') btnHtml += `<button onclick="event.stopPropagation(); resetBadge();" class="ripple-btn" style="margin-top:5px; background:rgba(255,45,120,0.1); border:1px solid rgba(255,45,120,0.3); color:#ff2d78; padding:4px 8px; border-radius:6px; font-size:11px; width:100%; cursor:pointer;">Снять</button>`;
                const key = cachePreviewItem(b);
                html += `<div class="shop-item" onclick="startPreviewById('badge', '${key}', ${isOwned})"><div class="shop-img" style="background: #222; display:flex; align-items:center; justify-content:center;"><img src="${safeUrl(b.image_url)}" style="width:50px; height:50px; object-fit:contain;"></div><div class="shop-info"><div class="shop-name">${escapeHTML(b.name)}</div>${btnHtml}</div></div>`;
            });
        });
        container.innerHTML = html || `<div style="grid-column: 1/-1; text-align: center; color: #888;">${currentShopView === 'inventory' ? 'В инвентаре пусто' : 'Пока нет значков'}</div>`;
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div style="grid-column: 1/-1; text-align: center; color: #ff4444;">Ошибка загрузки</div>';
    }
}

async function buyItem(type, itemId, price, btnEl = null) {
    if (btnEl) btnEl.disabled = true;
    try {
        const result = await oaXPCall('oa_xp_buy', {p_type:type, p_item:String(itemId)});
        if (!result) return;
        showToast(result.already_owned ? 'Предмет уже в инвентаре' : 'Покупка успешна!');
        const equip = {title:applyTitle, effect:applyEffect, badge:applyBadge, frame:applyFrame}[type];
        if (equip) await equip(itemId);
    } catch (error) {
        showToast(error.message === 'not_enough_coins' ? 'Недостаточно монет!' : 'Не удалось купить предмет');
    } finally { if (btnEl) btnEl.disabled = false; }
}

async function oaEquipOwnedItem(type, itemId) {
    const account = MY_ID;
    if (!account || !supabaseClient) return false;
    const { data, error } = await supabaseClient.rpc('oa_equip_item', {
        p_type: type,
        p_item: itemId == null ? null : Number(itemId)
    });
    if (error) throw error;
    if (MY_ID !== account) return false;
    if (data?.ok !== true) throw new Error('equip_failed');
    await loadProfileData();
    return MY_ID === account;
}

async function applyTitle(titleId) {
    try {
        if (await oaEquipOwnedItem('title', titleId)) switchShopView('inventory');
    } catch (error) {
        console.error('Equip title failed:', error);
        showToast('Не удалось надеть титул');
    }
}
async function resetTitle() {
    try {
        if (await oaEquipOwnedItem('title', null)) switchShopView('inventory');
    } catch (error) {
        console.error('Unequip title failed:', error);
        showToast('Не удалось снять титул');
    }
}
async function applyEffect(effectId) {
    try {
        if (await oaEquipOwnedItem('effect', effectId)) switchShopView('inventory');
    } catch (error) {
        console.error('Equip effect failed:', error);
        showToast('Не удалось надеть эффект');
    }
}
async function resetEffect() {
    try {
        if (await oaEquipOwnedItem('effect', null)) switchShopView('inventory');
    } catch (error) {
        console.error('Unequip effect failed:', error);
        showToast('Не удалось снять эффект');
    }
}
async function applyBadge(badgeId) {
    try {
        if (await oaEquipOwnedItem('badge', badgeId)) switchShopView('inventory');
    } catch (error) {
        console.error('Equip badge failed:', error);
        showToast('Не удалось надеть значок');
    }
}
async function resetBadge() {
    try {
        if (await oaEquipOwnedItem('badge', null)) switchShopView('inventory');
    } catch (error) {
        console.error('Unequip badge failed:', error);
        showToast('Не удалось снять значок');
    }
}
async function applyFrame(frameId) {
    try {
        if (await oaEquipOwnedItem('frame', frameId)) switchShopView('inventory');
    } catch (error) {
        console.error('Equip frame failed:', error);
        showToast('Не удалось надеть рамку');
    }
}

async function buyBanner(bannerId) {
    const account = MY_ID;
    try {
        if (!await oaXPCall('oa_xp_buy', {p_type:'banner', p_item:String(bannerId)}) || account !== MY_ID) return;
        if (account !== MY_ID) return;
        if (!await oaEquipOwnedItem('banner', bannerId)) return;
        showToast('Баннер надет!');
        switchShopView('inventory');
    } catch (error) {
        showToast(error.message === 'not_enough_coins' ? 'Недостаточно монет!' : 'Не удалось получить баннер');
    }
}

async function applyBanner(bannerId, switchToInventory = true) {
    const account = MY_ID;
    const id = Number(bannerId);
    if (!account || !supabaseClient) return false;
    if (!Number.isSafeInteger(id) || id <= 0) {
        showToast('Некорректный баннер');
        return false;
    }
    try {
        if (!await oaEquipOwnedItem('banner', id) || account !== MY_ID) return false;
        showToast('Баннер надет!');
        if (switchToInventory) switchShopView('inventory');
        return true;
    } catch (error) {
        console.error('Equip banner failed:', error);
        showToast(error?.message === 'item_not_owned' ? 'Баннера нет в инвентаре' : 'Не удалось надеть баннер');
        return false;
    }
}

async function resetBanner() {
    if (!MY_ID || !supabaseClient) return;
    try {
        if (!await oaEquipOwnedItem('banner', null)) return;
        showToast('Баннер снят');
        switchShopView('inventory');
    } catch (error) {
        console.error('Unequip banner failed:', error);
        showToast('Не удалось снять баннер');
    }
}

// ==========================================
// 8. ДРУЗЬЯ
// ==========================================
function switchFriendsTab(tab, element) {
    currentFriendsTab = tab;
    document.querySelectorAll('#screen-friends .oa-friends-tabs .my-list-tab').forEach(el => {
        const active = el === element;
        el.classList.toggle('active', active);
        el.setAttribute('aria-selected', String(active));
    });
    document.getElementById('friends-list-container').style.display = tab === 'friends' ? 'block' : 'none';
    document.getElementById('requests-list-container').style.display = tab === 'requests' ? 'block' : 'none';
    if (tab === 'friends') loadFriends();
    else loadFriendRequests();
}

async function loadFriends() {
    const listContainer = document.getElementById('friends-list-container');
    if (!listContainer || !supabaseClient || !MY_ID) return;
    listContainer.innerHTML = Skeletons.friends(3);
    const friendIdEl = document.getElementById('my-friend-id');
    if (friendIdEl) friendIdEl.textContent = MY_PUBLIC_ID || '...';

    try {
        const { data: accepted } = await supabaseClient.from('friends').select('friend_id').eq('user_id', MY_ID).eq('status', 'accepted');
        if (!accepted || accepted.length === 0) {
            listContainer.innerHTML = `
            <div class="oa-friends-empty">
                <div class="oa-friends-empty-icon"><svg><use href="#oa-friends"></use></svg></div>
                <h3>Пока никого нет</h3>
                <p>Здесь будут твои друзья. Найди знакомых по Onika ID или поделись своим номером.</p>
                <button type="button" class="ripple-btn" onclick="shareMyId()"><svg><use href="#oa-send"></use></svg> Пригласить друга</button>
            </div>`;
            return;
        }
        const accIds = accepted.map(f => f.friend_id);
        const { data: accUsers } = await supabaseClient.from('users').select(OA_PUBLIC_USER_FIELDS).in('id', accIds);
        if (!accUsers || accUsers.length === 0) {
            listContainer.innerHTML = '<div style="padding: 20px; color: #888; text-align: center;">Ошибка загрузки друзей</div>';
            return;
        }
        const premiumIds = await oaGetPremiumUserIds(accUsers.map(friend => friend.id));
        let html = '';
        accUsers.forEach(friend => {
            const nameChar = friend.name && friend.name[0] ? escapeHTML(friend.name[0].toUpperCase()) : '?';
            const avatarUrl = friend.avatar_url ? safeUrl(friend.avatar_url) : '';
            html += `<div class="friend-card oa-friend-card" data-id="${escapeHTML(String(friend.id))}" onclick="openFriendProfileFromCard(this)"><div class="friend-avatar">${avatarUrl ? `<img src="${avatarUrl}" onerror="this.style.display='none'; this.parentElement.innerHTML='${nameChar}';">` : nameChar}</div><div class="friend-info"><h3>${oaPremiumIdentityMarkup(premiumIds.has(String(friend.id)), true)}<span>${escapeHTML(friend.name)}</span></h3><p>ID: ${escapeHTML(friend.public_id || '...')} • Ур. ${Math.floor((friend.xp || 0) / 100) + 1}</p></div><span class="oa-friend-chevron" aria-hidden="true">›</span></div>`;
        });
        listContainer.innerHTML = html;
    } catch (e) {
        console.error(e);
        listContainer.innerHTML = '<div class="oa-friend-error">Не удалось загрузить друзей</div>';
    }
}

function openFriendProfileFromCard(el) {
    const id = el.dataset.id;
    if (id) openFriendProfile(id);
}

async function loadFriendRequests() {
    const container = document.getElementById('requests-list-container');
    if (!container || !supabaseClient || !MY_ID) return;
    container.innerHTML = Skeletons.friends(2);
    try {
        const { data: incoming } = await supabaseClient.from('friends').select('user_id').eq('friend_id', MY_ID).eq('status', 'pending');
        const { data: outgoing } = await supabaseClient.from('friends').select('friend_id').eq('user_id', MY_ID).eq('status', 'pending');
        let html = '';
        if (incoming && incoming.length > 0) {
            html += '<h3 class="oa-friend-section-title">Входящие заявки</h3>';
            const inIds = incoming.map(f => f.user_id);
            const { data: inUsers } = await supabaseClient.from('users').select(OA_PUBLIC_USER_FIELDS).in('id', inIds);
            if (inUsers && inUsers.length > 0) {
                const inPremiumIds = await oaGetPremiumUserIds(inUsers.map(user => user.id));
                inUsers.forEach(u => {
                    const nameChar = u.name && u.name[0] ? escapeHTML(u.name[0].toUpperCase()) : '?';
                    const avatarUrl = u.avatar_url ? safeUrl(u.avatar_url) : '';
                    html += `<div class="friend-card oa-friend-card oa-friend-incoming"><div class="friend-avatar">${avatarUrl ? `<img src="${avatarUrl}" onerror="this.style.display='none'; this.parentElement.innerHTML='${nameChar}';">` : nameChar}</div><div class="friend-info"><h3>${oaPremiumIdentityMarkup(inPremiumIds.has(String(u.id)), true)}<span>${escapeHTML(u.name)}</span></h3><p>ID: ${escapeHTML(u.public_id || '...')}</p></div><div style="display: flex; gap: 8px; margin-left: auto;"><button data-action="accept-friend" data-id="${escapeHTML(String(u.id))}" class="ripple-btn oa-friend-action is-accept" aria-label="Принять заявку"><svg style="width:16px;height:16px;fill:none;stroke:#fff;stroke-width:2;"><use href="#oa-check"></use></svg></button><button data-action="reject-friend" data-id="${escapeHTML(String(u.id))}" class="ripple-btn oa-friend-action is-reject" aria-label="Отклонить заявку"><svg style="width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2;"><use href="#oa-close"></use></svg></button></div></div>`;
                });
            }
        }
        if (outgoing && outgoing.length > 0) {
            html += '<h3 class="oa-friend-section-title is-outgoing">Исходящие заявки</h3>';
            const outIds = outgoing.map(f => f.friend_id);
            const { data: outUsers } = await supabaseClient.from('users').select(OA_PUBLIC_USER_FIELDS).in('id', outIds);
            if (outUsers && outUsers.length > 0) {
                const outPremiumIds = await oaGetPremiumUserIds(outUsers.map(user => user.id));
                outUsers.forEach(u => {
                    const nameChar = u.name && u.name[0] ? escapeHTML(u.name[0].toUpperCase()) : '?';
                    const avatarUrl = u.avatar_url ? safeUrl(u.avatar_url) : '';
                    html += `<div class="friend-card oa-friend-card oa-friend-outgoing"><div class="friend-avatar">${avatarUrl ? `<img src="${avatarUrl}" onerror="this.style.display='none'; this.parentElement.innerHTML='${nameChar}';">` : nameChar}</div><div class="friend-info"><h3>${oaPremiumIdentityMarkup(outPremiumIds.has(String(u.id)), true)}<span>${escapeHTML(u.name)}</span></h3><p>ID: ${escapeHTML(u.public_id || '...')}</p></div><div style="margin-left: auto; display: flex; align-items: center; gap: 10px;"><span style="font-size: 12px; color: #888;">Ожидает...</span><button data-action="cancel-request" data-id="${escapeHTML(String(u.id))}" class="ripple-btn oa-friend-cancel">Отменить</button></div></div>`;
                });
            }
        }
        if (!html) {
            html = `<div class="oa-friends-empty">
                <div class="oa-friends-empty-icon"><svg><use href="#oa-message"></use></svg></div>
                <h3>Заявок пока нет</h3>
                <p>Когда кто-нибудь отправит тебе запрос или ты пригласишь друга, заявки появятся здесь.</p>
            </div>`;
        }
        container.innerHTML = html;
    } catch (e) {
        console.error(e);
        container.innerHTML = '<div class="oa-friend-error">Не удалось загрузить заявки</div>';
    }
}

document.addEventListener('click', (e) => {
    const acceptBtn = e.target.closest('[data-action="accept-friend"]');
    if (acceptBtn) { e.stopPropagation(); acceptFriend(acceptBtn.dataset.id); return; }
    const rejectBtn = e.target.closest('[data-action="reject-friend"]');
    if (rejectBtn) { e.stopPropagation(); rejectFriend(rejectBtn.dataset.id); return; }
    const cancelBtn = e.target.closest('[data-action="cancel-request"]');
    if (cancelBtn) { e.stopPropagation(); cancelFriendRequest(cancelBtn.dataset.id); return; }
});

document.getElementById('friend-search-input')?.addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
});
document.getElementById('friend-search-input')?.addEventListener('keydown', event => {
    if (event.key === 'Enter') searchFriend();
});

async function searchFriend() {
    const searchId = document.getElementById('friend-search-input').value.trim();
    const resultContainer = document.getElementById('search-result-container');
    if (!searchId) { showToast('Введи ID друга'); return; }
    if (!/^\d{6}$/.test(searchId)) { showToast('ID должен состоять из 6 цифр'); return; }
    if (!supabaseClient) return;
    if (String(searchId) === String(MY_PUBLIC_ID)) {
        resultContainer.innerHTML = '<div style="color: #ffd700; text-align: center; font-size: 14px; padding: 10px;">Это ваш ID</div>';
        return;
    }
    resultContainer.innerHTML = '<div style="color: #888; text-align: center; font-size: 14px; padding: 10px;">Поиск...</div>';
    try {
        const { data: userData } = await supabaseClient.from('users').select(OA_PUBLIC_USER_FIELDS).eq('public_id', searchId).single();
        if (!userData) {
            resultContainer.innerHTML = '<div style="color: #ff4444; text-align: center; font-size: 14px; padding: 10px;">Игрок с таким ID не найден</div>';
            return;
        }
        const userPremiumIds = await oaGetPremiumUserIds([userData.id]);
        const nameChar = userData.name && userData.name[0] ? escapeHTML(userData.name[0].toUpperCase()) : '?';
        const avatarUrl = userData.avatar_url ? safeUrl(userData.avatar_url) : '';
        resultContainer.innerHTML = `<div class="friend-card" style="margin: 0; background: rgba(91,91,255,0.1); border-color: #5b5bff;"><div class="friend-avatar">${avatarUrl ? `<img src="${avatarUrl}">` : nameChar}</div><div class="friend-info"><h3>${oaPremiumIdentityMarkup(userPremiumIds.has(String(userData.id)), true)}<span>${escapeHTML(userData.name)}</span></h3><p>ID: ${escapeHTML(userData.public_id || '...')}</p></div><button onclick="sendFriendRequest('${escapeHTML(String(userData.id))}')" style="background: #5b5bff; color: #fff; border: none; padding: 8px 15px; border-radius: 10px; font-weight: bold; margin-left: auto; cursor: pointer;">Заявка</button></div>`;
    } catch {
        resultContainer.innerHTML = '<div style="color: #ff4444; text-align: center; font-size: 14px; padding: 10px;">Ошибка поиска</div>';
    }
}

async function sendFriendRequest(friendId, options = {}) {
    if (!supabaseClient) { showToast('Нет соединения'); return; }
    if (!oaRequireAccount()) return;
    const account = MY_ID;
    if (String(friendId) === String(account)) { showToast('Нельзя добавить себя'); return; }

    try {
        const {data: result, error} = await supabaseClient.rpc('oa_friend_request', {p_friend_id:friendId});
        if (MY_ID !== account) return false;
        if (error) throw error;

        if (result === 'request_sent') {
            if (!options.fromProfile) {
                document.getElementById('search-result-container')?.replaceChildren();
                const searchInput = document.getElementById('friend-search-input');
                if (searchInput) searchInput.value = '';
                const reqTab = document.querySelector('.my-list-tabs .my-list-tab:nth-child(2)');
                if (reqTab) switchFriendsTab('requests', reqTab);
            }
            showToast('Заявка отправлена!');
            return true;
        }
        if (result === 'accepted') {
            showToast('Вы теперь друзья!');
            loadFriendRequests();
            loadFriends();
            return true;
        }
        if (result === 'already_friends') { showToast('Вы уже друзья!'); return true; }
        if (result === 'request_pending') { showToast('Заявка уже отправлена'); return true; }
        if (result === 'user_not_found') { showToast('Пользователь не найден'); return false; }
        throw new Error('Неожиданный ответ сервера');
    } catch (error) {
        console.error('Friend request failed:', error);
        showToast('Не удалось отправить заявку');
        return false;
    }
}

async function acceptFriend(userId) {
    if (!supabaseClient || !oaRequireAccount()) return;
    const account = MY_ID;
    try {
        const {data: result, error} = await supabaseClient.rpc('oa_friend_accept', {p_user_id:userId});
        if (MY_ID !== account) return;
        if (error) throw error;
        if (result !== 'accepted') {
            showToast('Заявка уже недоступна');
            loadFriendRequests();
            return;
        }
        showToast('Заявка принята!');
        loadFriendRequests();
        loadFriends();
    } catch (error) {
        console.error('Friend accept failed:', error);
        showToast('Не удалось принять заявку');
    }
}

async function rejectFriend(userId) {
    if (!supabaseClient) return;
    try {
        await supabaseClient.from('friends').delete().eq('user_id', userId).eq('friend_id', MY_ID);
        showToast('Заявка отклонена');
        loadFriendRequests();
    } catch (e) { console.error(e); }
}

async function cancelFriendRequest(friendId) {
    if (!supabaseClient) return;
    try {
        await supabaseClient.from('friends').delete().eq('user_id', MY_ID).eq('friend_id', friendId).eq('status', 'pending');
        showToast('Заявка отменена');
        loadFriendRequests();
    } catch (e) { console.error(e); showToast('Ошибка'); }
}

async function removeFriend(friendId) {
    if (!supabaseClient) return;
    try {
        const { error } = await supabaseClient.from('friends').delete().or(`and(user_id.eq.${MY_ID},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${MY_ID})`);
        if (error) throw error;
        showToast('Удален из друзей');
        switchTab('friends');
    } catch (e) { console.error(e); showToast('Ошибка удаления'); }
}

async function openFriendProfile(id, name = '') {
    if (!supabaseClient) return;
    if (window._currentFriendLoadingId === id) return;
    window._currentFriendLoadingId = id;

    switchTab('friend-profile');
    const container = document.getElementById('friend-profile-content');
    container.innerHTML = `
        <section class="oa-detail-loading" role="status" aria-live="polite">
            <div class="oa-detail-loading-art" aria-hidden="true">
                <span class="oa-detail-loading-orbit oa-detail-loading-orbit-one"></span>
                <span class="oa-detail-loading-orbit oa-detail-loading-orbit-two"></span>
                <span class="oa-detail-loading-star">✦</span>
                <span class="oa-detail-loading-core"><span></span></span>
            </div>
            <p class="oa-detail-loading-eyebrow">ONIKAANIME</p>
            <h2>Открываем мир аниме</h2>
            <p class="oa-detail-loading-caption">Загружаем описание, кадры и информацию…</p>
            <div class="oa-detail-loading-progress" aria-hidden="true"><span></span></div>
        </section>`;

    try {
        const { data: friend, error } = await supabaseClient.from('users').select(OA_PUBLIC_USER_FIELDS).eq('id', id).single();
        if (error || !friend) throw new Error('Не найден');
        const friendPremiumIds = await oaGetPremiumUserIds([friend.id]);
        const friendIsPremium = friendPremiumIds.has(String(friend.id));

        let friendshipStatus = 'none';
        if (MY_ID && MY_ID !== id) {
            const { data: outReq } = await supabaseClient.from('friends')
                .select('status').eq('user_id', MY_ID).eq('friend_id', id).limit(1);
            if (outReq && outReq.length > 0) {
                friendshipStatus = outReq[0].status === 'accepted' ? 'accepted' : 'pending_out';
            } else {
                const { data: inReq } = await supabaseClient.from('friends')
                    .select('status').eq('user_id', id).eq('friend_id', MY_ID).limit(1);
                if (inReq && inReq.length > 0) {
                    friendshipStatus = inReq[0].status === 'accepted' ? 'accepted' : 'pending_in';
                }
            }
        }

        const {level:lvl, progress:currentLevelXP} = oaLevel(friend.xp);

        let friendBannerUrl = '';
        if (friend.active_banner) {
            const { data: b } = await supabaseClient.from('banners').select('image_url').eq('id', friend.active_banner).single();
            if (b) friendBannerUrl = safeUrl(b.image_url);
        }

        let friendFrameUrl = '';
        if (friend.active_frame) {
            const { data: frame } = await supabaseClient.from('frames').select('image_url').eq('id', friend.active_frame).single();
            if (frame) friendFrameUrl = safeUrl(frame.image_url);
        }

        let friendTitleHtml = '';
        if (friend.active_title) {
            const { data: t } = await supabaseClient.from('titles').select('*').eq('id', friend.active_title).single();
            if (t) {
                if (t.is_animated) friendTitleHtml = `<div class="user-title-display animated-title" data-title="${escapeHTML(t.animation_key || 'gold')}" style="margin-top: 10px;"><span class="title-text">${escapeHTML(t.name)}</span></div>`;
                else friendTitleHtml = `<div class="user-title-display" style="color: ${escapeHTML(t.color)}; border-color: ${escapeHTML(t.color)}; margin-top: 10px;">${escapeHTML(t.name)}</div>`;
            }
        }

        let friendEffectClass = '';
        if (friend.active_effect) {
            const { data: e } = await supabaseClient.from('effects').select('css_class').eq('id', friend.active_effect).single();
            if (e) friendEffectClass = e.css_class;
        }

        let friendBadgeHtml = '';
        if (friend.active_badge) {
            const { data: bd } = await supabaseClient.from('badges').select('image_url').eq('id', friend.active_badge).single();
            const safeBadge = bd ? safeUrl(bd.image_url) : '';
            if (safeBadge) friendBadgeHtml = `<img src="${safeBadge}" class="user-badge-icon" alt="badge">`;
        }

        const avatarUrl = friend.avatar_url ? safeUrl(friend.avatar_url) : '';
        const nameChar = friend.name && friend.name[0] ? escapeHTML(friend.name[0].toUpperCase()) : '?';
        const avatarHtml = avatarUrl ? `<img src="${avatarUrl}" style="width: 100%; height: 100%; object-fit: cover;">` : nameChar;

        // ✅ Аватарка теперь 110px, как и в основном профиле
        container.innerHTML = `
            <div class="oa-public-profile">
                <div id="friend-profile-banner" class="profile-banner" style="position:relative;width:100%;height:280px;background:${friendBannerUrl ? `url('${friendBannerUrl}')` : 'linear-gradient(180deg,#2a2a3e 0%,#14141f 100%)'};background-size:cover;background-position:center;border-radius:0 0 24px 24px;">
                    <div class="effect-container" id="friend-particle-container" style="border-radius:0 0 24px 24px;"></div>
                    <div style="position:absolute;bottom:-40px;left:50%;transform:translateX(-50%);z-index:10;">
                        <div class="avatar-container" id="friend-avatar-wrap" style="position:relative;width:110px;height:110px;margin:0;">
                            <div class="avatar" style="width:100%;height:100%;border-radius:50%;background:#222;border:4px solid #14141f;display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:bold;overflow:hidden;position:relative;z-index:2;">${avatarHtml}</div>
                        </div>
                    </div>
                </div>

                <div class="profile-identity" style="padding:55px 20px 20px;text-align:center;position:relative;z-index:5;">
                    <h1 style="font-size:28px;font-weight:900;color:#fff;margin:0 0 8px;line-height:1.1;display:flex;align-items:center;justify-content:center;gap:8px;flex-wrap:wrap;">
                        ${oaPremiumIdentityMarkup(friendIsPremium)}<span>${escapeHTML(friend.name || 'Пользователь')}</span>${friendBadgeHtml}
                    </h1>
                    ${friendTitleHtml ? `<div style="margin-bottom:15px;">${friendTitleHtml}</div>` : ''}
                    <div class="id-container" style="background:transparent;border:1px solid rgba(255,255,255,.15);padding:10px 20px;border-radius:16px;display:inline-flex;align-items:center;gap:10px;margin:0 auto;">
                        <span style="color:#888;font-size:13px;font-weight:500;">ID:</span>
                        <span style="color:#fff;font-weight:700;font-size:16px;letter-spacing:1px;">${escapeHTML(friend.public_id || '...')}</span>
                    </div>
                </div>

                <div style="padding:0 20px;">
                    <div class="xp-capsule profile-gamification" role="group" aria-label="Прогресс уровня">
                        <div class="oa-xp-heading">
                            <div class="oa-xp-level">
                                <span class="oa-xp-badge" data-tier="${Math.min(9,Math.floor((lvl-1)/10))}" role="img" aria-label="Значок уровня ${lvl}">${oaLevelBadgeSVG(lvl)}</span>
                                <span class="oa-xp-caption">УРОВЕНЬ</span>
                                <strong>LVL <span id="friend-level">${lvl}</span></strong>
                            </div>
                            <strong class="oa-xp-value" id="friend-xp-current">${lvl === 999 ? 'Макс. уровень' : `${currentLevelXP} / 100 XP`}</strong>
                        </div>
                        <div class="oa-xp-track" aria-hidden="true">
                            <div id="friend-xp-bar" style="width:${currentLevelXP}%;"></div>
                        </div>
                    </div>
                </div>

                <div style="padding:15px 20px;">
                    <div class="oa-public-profile-metrics">
                        <div class="profile-stat-tile">
                            <svg style="width:24px;height:24px;fill:none;stroke:#5b5bff;stroke-width:2;margin-bottom:4px;"><use href="#oa-clock"></use></svg>
                            <strong>${Math.floor((Number(friend.minutes_watched) || 0) / 60)}</strong><span>Часов просмотра</span>
                        </div>
                        <div class="profile-stat-tile">
                            <strong style="color:#ff4500;">${Number(friend.days_streak) || 0}</strong><span>Дней подряд</span>
                        </div>
                        <div class="profile-stat-tile">
                            <strong style="color:#ffd700;">${Array.isArray(friend.unlocked_achievements) ? friend.unlocked_achievements.length : 0}</strong><span>Ачивок</span>
                        </div>
                    </div>
                </div>

                <div style="padding:0 20px 20px;">
                    <section class="profile-stat-panel oa-public-profile-panel">
                        <div class="profile-panel-heading"><h3>Статистика</h3></div>
                        <div class="profile-stat-layout">
                            <div class="stat-list">
                                <div class="stat-row"><span class="stat-dot" style="background:#6b8e23;"></span><span>Смотрю</span><strong id="friend-stat-watching">0</strong></div>
                                <div class="stat-row"><span class="stat-dot" style="background:#5959ff;"></span><span>В планах</span><strong id="friend-stat-planned">0</strong></div>
                                <div class="stat-row"><span class="stat-dot" style="background:#5b5bff;"></span><span>Просмотрено</span><strong id="friend-stat-completed">0</strong></div>
                                <div class="stat-row"><span class="stat-dot" style="background:#ff69b4;"></span><span>Любимое</span><strong id="friend-stat-favorite">0</strong></div>
                                <div class="stat-row"><span class="stat-dot" style="background:#e74c3c;"></span><span>Заброшено</span><strong id="friend-stat-dropped">0</strong></div>
                            </div>
                            <div class="profile-stat-chart"><div id="friend-donut-chart" class="donut"></div></div>
                        </div>
                        <div class="profile-stat-footer">
                            <div><span>Время просмотра</span><strong id="friend-stat-total-time">~ 0 дн. 0 ч.</strong></div>
                            <div><span>Всего серий</span><strong>${Number(friend.episodes_watched) || 0}</strong></div>
                        </div>
                    </section>
                </div>

                <div style="padding:0 20px 20px;">
                    <section class="oa-profile-genre-card oa-public-profile-panel">
                        <h3>Любимые жанры</h3>
                        <div id="friend-genre-chart-container" class="oa-profile-genre-chart"></div>
                        <p>На основе списка аниме этого пользователя.</p>
                    </section>
                </div>

                ${id !== MY_ID && friendshipStatus === 'accepted' ? `<div style="padding:0 20px 20px;"><button onclick="removeFriend('${escapeHTML(String(friend.id))}')" class="ripple-btn" style="width:100%;padding:14px;border-radius:14px;border:1px solid rgba(255,45,120,.3);background:rgba(255,45,120,.1);color:#ff2d78;font-weight:bold;font-size:15px;cursor:pointer;">Удалить из друзей</button></div>` : ''}
            </div>
        `;

        document.getElementById('friend-profile-banner')?.insertAdjacentHTML('afterbegin', '<button type="button" class="oa-public-profile-back" onclick="switchTab(previousScreen || \'friends\')" aria-label="Назад"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>');


        setTimeout(() => {
            renderEffectParticles(document.getElementById('friend-particle-container'), friendEffectClass);
            loadProfileStats(id, true);
            loadGenreChart(id, true);
        }, 100);

    } catch (e) {
        console.error(e);
        container.innerHTML = '<div style="text-align: center; padding: 40px; color: #ff4444;">Ошибка загрузки профиля</div>';
    } finally {
        window._currentFriendLoadingId = null;
    }
}

// Берёт английское название из данных карточки или загружает его из Shikimori.
async function getAnimeEnglishTitle(anime) {
    const direct = [anime?.title_english, anime?.english_title, anime?.titleEnglish,
        anime?.titles?.english, anime?.titles?.en, anime?.name_english, anime?.nameEnglish]
        .map(value => playerText(value, '').trim()).find(Boolean);
    if (direct) return direct;

    const shikimoriId = getAnimeShikimoriId(anime);
    if (!shikimoriId) return '';
    try {
        const details = await API_Shikimori.get(shikimoriId);
        return [details?.name, details?.title_english, details?.english,
            details?.titles?.english, details?.titles?.en]
            .map(value => playerText(value, '').trim()).find(Boolean) || '';
    } catch (error) {
        console.warn('Не удалось получить английское название Shikimori:', error);
        return '';
    }
}

// ==========================================
// 9. ПЛЕЕР — AniLiberty API v1 + HLS
// ==========================================
let currentAnimeForPlayer = null, selectedVoice = 'AniLiberty', selectedPlayer = 'HLS.js';
let selectedPlayerId = 'hls';
let currentAniLibertyReleases = [], currentAniLibertyEpisodes = [], currentAniLibertyRelease = null;
let currentAnimeVostReleases = [];
let currentDreamersCastReleases = [];
let oaCurrentReleaseLoader = loadAniLibertyRelease;
let oaSelectedVoiceLabel = 'AniLibria';
let isAniLibertySearchLoading = false;
let isAnimeVostSearchLoading = false;
let isDreamersCastSearchLoading = false;
let currentAniLibertySearchDiagnostics = { anime: null, seasonNumber: null, attempts: [] };
let oaRecentRequest = 0;
let oaResumeRequestController = null;
let oaWatchBackTab = 'episodes';
let oaHomeVisit = 0;
const ANILIBERTY_API_BASE = 'https://anilibria.top/api/v1';
const VOICES = [{ id: 'anilibria', name: 'AniLiberty', icon: '🎙️' }];
const PLAYERS = [{ id: 'hls', name: 'Встроенный HLS-плеер', icon: '▶️' }];

function playerText(value, fallback = '') {
    if (value == null) return fallback;
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (Array.isArray(value)) return value.map(x => playerText(x)).filter(Boolean).join(', ') || fallback;
    if (typeof value === 'object') {
        for (const key of ['main', 'ru', 'russian', 'english', 'name', 'title', 'value', 'description', 'alternative']) {
            if (value[key] != null) {
                const text = playerText(value[key]);
                if (text) return text;
            }
        }
    }
    return fallback;
}

async function aniLibertyRequest(path, signal) {
    const sourceUrl = new URL(path, 'https://anilibria.top/api/v1');
    const edgeBase = 'https://onika-api-edge.support-onikaanime.workers.dev';
    let edgeUrl;
    if (sourceUrl.pathname === '/app/search/releases') {
        const query = sourceUrl.searchParams.get('query');
        if (!query || query.length > 256) throw new Error('Некорректный поисковый запрос AniLiberty.');
        edgeUrl = new URL('/api/aniliberty/search', edgeBase);
        edgeUrl.searchParams.set('query', query);
    } else {
        const match = sourceUrl.pathname.match(/^\/anime\/releases\/([a-zA-Z0-9_-]{1,128})$/);
        if (!match) throw new Error('Неподдерживаемый запрос AniLiberty.');
        edgeUrl = new URL('/api/aniliberty/release/' + encodeURIComponent(match[1]), edgeBase);
    }
    const response = await oaApiFetch(edgeUrl, {signal, headers:{Accept:'application/json'}});
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error(`AniLiberty вернул не JSON (HTTP ${response.status}).`); }
    if (!response.ok) {
        const code = data?.error || `HTTP ${response.status}`;
        throw new Error(code === 'aniliberty_unavailable' ? 'AniLiberty временно недоступен через резервные API.'
            : code === 'release_not_found' ? 'Релиз AniLiberty не найден.'
            : `AniLiberty: ${code}`);
    }
    return data;
}

function collectPlayerArrays(root, predicate, maxDepth = 8) {
    const found = [], seen = new Set();
    function visit(value, depth) {
        if (!value || typeof value !== 'object' || depth > maxDepth || seen.has(value)) return;
        seen.add(value);
        if (Array.isArray(value)) {
            if (value.length && value.some(item => item && typeof item === 'object') && predicate(value)) found.push(value);
            value.forEach(item => visit(item, depth + 1));
        } else Object.values(value).forEach(item => visit(item, depth + 1));
    }
    visit(root, 0);
    return found;
}

function getAniLibertyReleaseList(data) {
    const arrays = collectPlayerArrays(data, arr => arr.some(item => item && typeof item === 'object' && (item.id != null || item.alias || item.release_id)));
    if (arrays.length) return arrays.sort((a, b) => b.length - a.length)[0];
    if (Array.isArray(data)) return data;
    return data && typeof data === 'object' ? [data] : [];
}

function getAniLibertyReleaseKey(release) {
    return release?.alias ?? release?.id ?? release?.release_id ?? release?.code ?? null;
}

function getAniLibertyReleaseTitle(release) {
    return playerText(release?.name, '') || playerText(release?.title, '') || playerText(release?.name_english, '') || playerText(release?.alias, '') || `Релиз ${release?.id ?? ''}`;
}

function getAniLibertyEpisodes(data) {
    if (Array.isArray(data?.episodes)) return data.episodes;
    const arrays = collectPlayerArrays(data, arr => arr.some(item => item && typeof item === 'object' && (
        item.ordinal != null || item.episode != null || item.hls_480 || item.hls_720 || item.hls_1080 || item.mp4
    )));
    return arrays.sort((a, b) => b.length - a.length)[0] || [];
}

function getAniLibertyStreams(episode) {
    const streams = new Map(), visited = new Set();
    function walk(value, path, depth) {
        if (!value || typeof value !== 'object' || visited.has(value) || depth > 7) return;
        visited.add(value);
        for (const [key, child] of Object.entries(value)) {
            const label = path ? `${path}_${key}` : key;
            if (typeof child !== 'string') { walk(child, label, depth + 1); continue; }
            if (!child.trim() || /(^|_)(preview|thumbnail|poster|sprite|trailer|teaser|opening|ending)(_|$)/i.test(label)) continue;
            const mp4 = /\.mp4(?:[?#]|$)/i.test(child) || /(^|_)mp4(_|$)/i.test(label);
            const hls = /\.m3u8(?:[?#]|$)/i.test(child) || /hls|m3u8/i.test(label);
            if (!mp4 && !hls) continue;
            let url;
            try { url = new URL(child, ANILIBERTY_API_BASE + '/'); } catch (_) { continue; }
            if (!/^https?:$/.test(url.protocol)) continue;
            const height = Number(label.match(/(?:^|_)(2160|1440|1080|720|576|540|480|360|288|240|184)(?:p)?(?:_|$)/i)?.[1]) || 0;
            const previous = streams.get(url.href);
            if (!previous || height > previous.height) streams.set(url.href, {url:url.href, height, hls:hls && !mp4, label});
        }
    }
    walk(episode, '', 0);
    return [...streams.values()].sort((x, y) => y.height - x.height);
}

function ensureAniLibertyPlayerStyles() {
    if (document.getElementById('oa-aniliberty-player-style')) return;
    const style = document.createElement('style');
    style.id = 'oa-aniliberty-player-style';
    style.textContent = `
      .oa-al-release{background:#14141f;border:1px solid rgba(255,255,255,.12);padding:16px;border-radius:14px;color:#fff}
      .oa-al-muted{color:#aaa;font-size:13px;margin-top:5px;overflow-wrap:anywhere}
      .oa-al-episode{background:#14141f;border:1px solid rgba(255,255,255,.1);padding:14px;border-radius:12px;color:#fff;display:flex;flex-direction:column;gap:10px}
      .oa-al-streams{display:flex;flex-wrap:wrap;gap:8px}
      .oa-al-streams button{border:0;border-radius:9px;background:#5b5bff;color:#fff;padding:10px 13px;font-weight:700;cursor:pointer}
      #player-list.oa-yummy-results{padding-bottom:calc(var(--nav-h, 76px) + env(safe-area-inset-bottom) + 28px)}
      .oa-yummy-heading{margin-bottom:2px}
      .oa-yummy-voice-card{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px 12px;width:100%;min-height:68px;padding:15px 48px 15px 16px;border:1px solid rgba(139,139,255,.25);border-radius:15px;background:linear-gradient(135deg,#1d1d30,#151520);color:#f2f1ff;text-align:left;cursor:pointer}
      .oa-yummy-voice-card strong{min-width:0;font-size:16px;line-height:1.35;overflow-wrap:anywhere}
      .oa-yummy-voice-card>span:not(.oa-yummy-voice-arrow){color:#aaa7bd;font-size:13px}
      .oa-yummy-voice-arrow{position:absolute;right:17px;top:50%;transform:translateY(-50%);font-size:27px;color:#b5b5fd}
      .oa-yummy-voice-card:focus-visible,.oa-yummy-back:focus-visible{outline:2px solid #b5b5fd;outline-offset:2px}
      .oa-yummy-back{min-height:38px;margin:0 0 12px;padding:7px 12px;border:1px solid rgba(139,139,255,.3);border-radius:10px;background:#202033;color:#c9c8ff;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer}
      #episodes-list .oa-yummy-native-count{margin:0 0 14px;font-size:14px}
      #episodes-list .oa-yummy-native-episode{font:inherit}
            .oa-yummy-episode-heading{display:flex;flex-direction:column;align-items:flex-start;gap:8px}
      .oa-yummy-selected-voice{font-size:clamp(18px,4vw,23px);line-height:1.3;overflow-wrap:anywhere}
      .oa-yummy-episode .oa-yummy-stream-button{appearance:none;-webkit-appearance:none;display:flex;align-items:center;justify-content:center;width:100%;min-height:46px;padding:10px 14px;border:1px solid rgba(139,139,255,.32);border-radius:11px;background:linear-gradient(110deg,#5050e8,#7777ff);color:#fff;font-family:inherit;font-size:15px;font-weight:700;line-height:1.3;text-align:center;cursor:pointer;box-shadow:0 5px 16px rgba(70,70,220,.2);transition:filter .18s,transform .18s}
      .oa-yummy-episode .oa-yummy-stream-button:hover{filter:brightness(1.1)}
      .oa-yummy-episode .oa-yummy-stream-button:active{transform:scale(.985)}
      .oa-yummy-episode .oa-yummy-stream-button:focus-visible{outline:2px solid #b5b5fd;outline-offset:3px}

      .oa-yummy-episode-list{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:12px;padding-bottom:calc(var(--nav-h, 76px) + env(safe-area-inset-bottom) + 28px)}
      .oa-yummy-episode{min-width:0;display:grid;gap:12px;overflow:hidden}
      .oa-yummy-episode>strong{font-size:20px;line-height:1.3}
      .oa-yummy-streams{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:9px;width:100%;min-width:0}
      .oa-yummy-streams .oa-yummy-stream-button{appearance:none;-webkit-appearance:none;display:flex;align-items:center;justify-content:center;width:100%;min-width:0;min-height:46px;padding:10px 13px;border:1px solid rgba(139,139,255,.28);border-radius:12px;background:linear-gradient(135deg,#292943,#202033);color:#f1f0ff;font-family:inherit;font-size:14px;font-weight:600;line-height:1.35;text-align:center;white-space:normal;overflow-wrap:anywhere;cursor:pointer;box-shadow:inset 0 1px rgba(255,255,255,.06);transition:background .18s,border-color .18s}
      .oa-yummy-streams .oa-yummy-stream-button:active{background:#393968;border-color:#9999ff}
      .oa-yummy-streams .oa-yummy-stream-button:focus-visible{outline:2px solid #b5b5fd;outline-offset:2px}
      @media(min-width:600px){.oa-yummy-streams{grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}}

      .oa-playback-error{position:absolute;z-index:12;left:50%;top:50%;transform:translate(-50%,-50%);width:min(520px,calc(100% - 28px));max-height:calc(100% - 120px);overflow:auto;padding:22px;border:1px solid rgba(123,123,255,.48);border-radius:18px;background:rgba(13,13,25,.96);box-shadow:0 18px 60px rgba(0,0,0,.62),0 0 34px rgba(91,91,255,.18);color:#fff;text-align:center;pointer-events:auto}
      .oa-playback-error h2{margin:0 0 10px;font-size:clamp(18px,4vw,24px)}
      .oa-playback-error p{margin:0;color:#c5c5df;font-size:14px;line-height:1.55;overflow-wrap:anywhere}
      .oa-playback-error .oa-playback-error-hint{margin-top:10px;color:#a8a8c8;font-size:12px}
      .oa-playback-error-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:9px;margin-top:18px}
      .oa-playback-error-actions button{min-height:42px;padding:10px 15px;border:1px solid rgba(139,139,255,.55);border-radius:11px;background:#242440;color:#fff;font-weight:700}
      .oa-playback-error-actions button:first-child{border:0;background:linear-gradient(110deg,#5050e8,#7777ff)}
      .oa-playback-error-actions button:disabled{opacity:.45;cursor:not-allowed}
      @media(max-width:600px){.oa-playback-error{padding:18px 14px}.oa-playback-error p{font-size:13px}}
    `;
    document.head.appendChild(style);
}

function appendAniLibertyDiagnosticDetails(container) {
    const diagnostics = currentAniLibertySearchDiagnostics || { attempts: [] };
    const wrap = document.createElement('section');
    wrap.className = 'oa-al-release';
    const heading = document.createElement('h3');
    heading.className = 'oa-al-release-title';
    heading.textContent = 'Диагностика поиска';
    const note = document.createElement('p');
    note.className = 'oa-al-muted';
    const anime = diagnostics.anime || {};
    const targetSeason = diagnostics.seasonNumber;
    note.textContent = `Карточка Shikimori: ${anime.title_ru || anime.title || 'без названия'}${anime.title_english ? ` · ${anime.title_english}` : ''}${anime.year ? ` · ${anime.year}` : ''}${targetSeason ? ` · ожидаемый сезон ${targetSeason}` : ' · номер сезона не распознан'}. Результаты ниже — кандидаты из API; сезон сверяйте по данным и списку серий.`;
    wrap.append(heading, note);

    const shikimoriDetails = document.createElement('details');
    shikimoriDetails.style.cssText = 'margin-top:10px;padding:10px;border:1px solid rgba(255,255,255,.1);border-radius:10px';
    const shikimoriSummary = document.createElement('summary');
    shikimoriSummary.textContent = 'Поля выбранного аниме Shikimori';
    const shikimoriPre = document.createElement('pre');
    shikimoriPre.style.cssText = 'max-height:360px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;color:#ddd';
    shikimoriPre.textContent = diagnostics.animeRaw || 'Данные карточки недоступны';
    shikimoriDetails.append(shikimoriSummary, shikimoriPre);
    wrap.appendChild(shikimoriDetails);

    const attemptsTitle = document.createElement('div');
    attemptsTitle.className = 'oa-al-muted';
    attemptsTitle.style.marginTop = '12px';
    attemptsTitle.textContent = 'Запросы к AniLiberty (ответы API):';
    wrap.appendChild(attemptsTitle);
    if (!diagnostics.attempts?.length) {
        const empty = document.createElement('div'); empty.className = 'oa-al-muted'; empty.textContent = 'Запросы ещё не выполнены.'; wrap.appendChild(empty);
    }
    (diagnostics.attempts || []).forEach((attempt, index) => {
        const details = document.createElement('details');
        details.style.cssText = 'margin-top:8px;padding:10px;border:1px solid rgba(255,255,255,.1);border-radius:10px';
        const summary = document.createElement('summary');
        summary.textContent = `${index + 1}. ${attempt.label} — запрос: ${attempt.query}; найдено объектов: ${attempt.count ?? 0}${attempt.error ? `; ошибка: ${attempt.error}` : ''}`;
        const pre = document.createElement('pre');
        pre.style.cssText = 'max-height:420px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px;color:#ddd';
        pre.textContent = attempt.rawText || (attempt.error ? attempt.error : 'Пустой ответ');
        details.append(summary, pre); wrap.appendChild(details);
    });
    container.appendChild(wrap);
}

function oaFlowCard(icon, heading, detail, action, disabled = false) {
    const card = document.createElement('button');
    card.type = 'button'; card.className = 'oa-flow-card'; card.disabled = disabled;
    const glyph = document.createElement('span'); glyph.className = 'oa-flow-icon'; glyph.textContent = icon; glyph.setAttribute('aria-hidden','true');
    const text = document.createElement('span');
    const title = document.createElement('strong'); title.textContent = heading;
    const description = document.createElement('small'); description.textContent = detail;
    const arrow = document.createElement('span'); arrow.className = 'oa-flow-arrow'; arrow.textContent = '›'; arrow.setAttribute('aria-hidden','true');
    text.append(title,description); card.append(glyph,text,arrow);
    card.addEventListener('click', action);
    return card;
}
const OA_VOICE_PROVIDERS = [
    {label:'AniLibria', releases:() => currentAniLibertyReleases, open:loadAniLibertyRelease, icon:'♫'},
    {label:'AnimeVost', releases:() => currentAnimeVostReleases, open:loadAnimeVostRelease, icon:'▶'},
    {label:'DreamersCast', releases:() => currentDreamersCastReleases, open:loadDreamersCastRelease, icon:'✦'}
];
function renderVoiceSelection() {
    const container = document.getElementById('voice-list');
    if (!container) return;
    const season = currentAniLibertySearchDiagnostics?.seasonNumber;
    const cards = OA_VOICE_PROVIDERS.flatMap(provider => {
        const releases = provider.releases();
        return releases.map(release => {
            const seasons = getAniLibertyReleaseSeasonNumbers(release);
            const mismatch = Boolean(provider.label === 'AniLibria' && season && seasons.length && !seasons.includes(season));
            const isMovie = ['movie', 'film'].includes(String(currentAnimeForPlayer?.kind || currentAnimeForPlayer?.type || '').toLowerCase());
            const count = ['AnimeVost','DreamersCast'].includes(provider.label) ? (Number(release.episodes_count) || Number(release.currentSeries) || null) : getAniLibertyReleaseEpisodeCount(release);
            const variant = provider.label === 'AniLibria' && releases.length > 1
                ? getAniLibertyReleaseTitle(release)
                : '';
            const hasDubVariant = variant && /дубляж|озвучк|voice|dub/i.test(variant);
            const detailParts = isMovie
                ? ['Русская озвучка', 'Фильм']
                : ['Русская озвучка', count ? `Серий: ${count}` : ''];
            if (hasDubVariant) detailParts.push(variant.slice(0, 72));
            else if (provider.label === 'AniLibria' && releases.length > 1) {
                detailParts.push(`Вариант ${releases.indexOf(release) + 1}`);
            }
            const detail = detailParts.filter(Boolean).join(' · ');
            return oaFlowCard(provider.icon || '♫',provider.label,detail,() => provider.open(release),mismatch);
        });
    });
    if (cards.length) container.replaceChildren(...cards);
    else if (isAniLibertySearchLoading || isAnimeVostSearchLoading || isDreamersCastSearchLoading) container.innerHTML = '<div class="oa-al-loading">Ищем доступные озвучки…</div>';
    else container.innerHTML = '<div class="oa-al-empty">Доступные озвучки не найдены.</div>';
}

function getAnimeJapaneseTitle(anime) {
    return [anime?.title_japanese, anime?.japanese_title, anime?.titleJapanese,
        anime?.japanese, anime?.titles?.japanese, anime?.titles?.ja]
        .map(x => playerText(x, '').trim()).find(Boolean) || '';
}

// Определяет явно указанную нумерацию сезона в заголовке.
function seasonNumberFromText(value) {
    const text = String(value ?? '').toLowerCase().replace(/[‐‑‒–—]/g, '-');
    const ordinals = { first:1, second:2, third:3, fourth:4, fifth:5, sixth:6, seventh:7, eighth:8, ninth:9, tenth:10,
        первый:1, первая:1, второй:2, вторая:2, третий:3, третья:3, четвертый:4, четвёртый:4, четвертая:4, четвёртая:4, пятый:5, пятая:5 };
    let m = text.match(/(?:^|[^a-zа-яё])(?:season|series|сезон)\s*#?\s*(\d{1,2})\b/i)
        || text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s._-]*(?:season|series)\b/i)
        || text.match(/(?:^|\s)(\d{1,2})\s*[- ]?(?:й|ый|ой|я)?\s*сезон(?:\s|$)/i)
        || text.match(/\b(?:s|season)[\s._-]?(\d{1,2})\b/i)
        || text.match(/第\s*(\d{1,2})\s*期/);
    if (m) return Number(m[1]);
    m = text.match(/\b(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/i)
        || text.match(/\bseason\s+(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/i);
    if (m) return ordinals[m[1].toLowerCase()] || null;
    m = text.match(/(?:^|\s)(первый|первая|второй|вторая|третий|третья|четвертый|четвёртый|четвертая|четвёртая|пятый|пятая)\s+сезон(?:\s|$)/i);
    return m ? (ordinals[m[1].toLowerCase()] || null) : null;
}

function getAnimeSeasonInfo(anime) {
    const titles = [anime?.title_english, anime?.english_title, anime?.titleEnglish,
        anime?.titles?.english, anime?.titles?.en, anime?.title_raw, anime?.title,
        anime?.title_ru, getAnimeJapaneseTitle(anime)]
        .map(x => playerText(x, '').trim()).filter(Boolean);
    for (const title of titles) {
        const number = seasonNumberFromText(title);
        if (number) return { number, title };
    }
    // Shikimori sometimes appends the sequel number without the word "season":
    // e.g. "Монолог фармацевта 3". Do not default such entries to season 1.
    for (const title of titles) {
        const suffix = title.match(/(?:^|\s)([2-9]|10)(?:\s+part\s+\d+)?\s*$/i);
        if (suffix) return { number: Number(suffix[1]), title };
    }
    return { number: null, title: '' };
}

function getAniLibertyReleaseSeasonNumbers(release) {
    const numbers = new Set(), seen = new Set();
    const titleKeys = /^(name|title|name_english|title_english|english|russian|alias|slug|code|season|series|part|ordinal)$/i;
    function visit(value, key = '', depth = 0) {
        if (value == null || depth > 7) return;
        if (typeof value === 'number' || typeof value === 'string') {
            if (/season|series|season_number|seasonnumber|number_of_season/i.test(key) && /^\s*\d{1,2}\s*$/.test(String(value))) numbers.add(Number(value));
            if (titleKeys.test(key) || /season|series/i.test(key)) {
                const parsed = seasonNumberFromText(value);
                if (parsed) numbers.add(parsed);
            }
            return;
        }
        if (typeof value !== 'object' || seen.has(value)) return;
        seen.add(value);
        if (Array.isArray(value)) { value.forEach((item, i) => visit(item, key || String(i), depth + 1)); return; }
        for (const [childKey, child] of Object.entries(value)) visit(child, childKey, depth + 1);
    }
    visit(release);
    return [...numbers];
}

function filterAniLibertyReleasesForSeason(releases, seasonNumber) {
    if (!seasonNumber) return { matched: releases, unmarked: releases, exact: false };
    const exact = [], unmarked = [];
    for (const release of releases) {
        const seasons = getAniLibertyReleaseSeasonNumbers(release);
        if (seasons.includes(seasonNumber)) exact.push(release);
        else if (!seasons.length) unmarked.push(release);
    }
    return { matched: exact.length ? exact : unmarked, unmarked, exact: exact.length > 0 };
}

function normalizeAniTitle(value) {
    const ordinals = {
        first:1, second:2, third:3, fourth:4, fifth:5,
        first_ru:1, second_ru:2, third_ru:3, fourth_ru:4, fifth_ru:5
    };
    return String(value || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/ё/g, 'е').replace(/[’'`]/g, '')
        .replace(/\b(first|second|third|fourth|fifth)\s+season\b/g, (_, word) => `${ordinals[word]} season`)
        .replace(/\b(первый|первая|второй|вторая|третий|третья|четвертый|четвертая|пятый|пятая)\s+сезон\b/g,
            (_, word) => `${({первый:1,первая:1,второй:2,вторая:2,третий:3,третья:3,четвертый:4,четвертая:4,пятый:5,пятая:5})[word]}`)
        .replace(/\b(\d{1,2})(?:st|nd|rd|th)?\s*season\b/g, '$1')
        .replace(/\b(\d{1,2})\s*сезон\b/g, '$1')
        .replace(/\b(?:19|20)\d{2}\b/g, ' ')
        .replace(/[^a-zа-яё0-9]+/gi, ' ').replace(/\s+/g, ' ').trim();
}
function releaseTitleCandidates(release) {
    const titles = [], seen = new Set();
    const wanted = /^(name|title|name_ru|title_ru|russian|name_english|title_english|english|japanese|original|alternative|alias|slug)$/i;
    function visit(value, key='', depth=0) {
        if (value == null || depth > 6) return;
        if (typeof value === 'string' || typeof value === 'number') {
            const text=String(value).trim();
            if (wanted.test(key) && text && !seen.has(text)) { seen.add(text); titles.push(text); }
            return;
        }
        if (typeof value !== 'object') return;
        if (Array.isArray(value)) { value.forEach((v,i)=>visit(v,key || String(i),depth+1)); return; }
        for (const [k,v] of Object.entries(value)) visit(v,k,depth+1);
    }
    visit(release);
    return titles;
}
function getAnimeReleaseYear(anime) {
    const sources = [
        anime?.year, anime?.premiereDate, anime?.aired_on, anime?.start_date,
        anime?.release_year, anime?.aired?.from, anime?.published?.from
    ];
    for (const value of sources) {
        const match = String(value ?? '').match(/\b(?:19|20)\d{2}\b/);
        if (match) return Number(match[0]);
    }
    return null;
}

function getReleaseYear(release) {
    const direct = [
        release?.year, release?.release_year, release?.releaseYear,
        release?.aired_on, release?.start_date, release?.premiered,
        release?.aired?.from, release?.published?.from
    ];
    for (const value of direct) {
        const match = String(value ?? '').match(/\b(?:19|20)\d{2}\b/);
        if (match) return Number(match[0]);
    }
    // Some catalog APIs put the year into the release title rather than a dedicated field.
    for (const title of releaseTitleCandidates(release)) {
        const match = title.match(/\b(?:19|20)\d{2}\b/);
        if (match) return Number(match[0]);
    }
    return null;
}

function oaReleaseYearMatches(release, anime) {
    const expectedYear = getAnimeReleaseYear(anime);
    const actualYear = getReleaseYear(release);
    // Missing year metadata is not a mismatch. Reject only a known, conflicting year.
    return !expectedYear || !actualYear || expectedYear === actualYear;
}

function makeAniLibertySearchTitle(title) {
    // AniLiberty search works well with a title slug; keep all title words, do not fuzzy-match.
    return normalizeAniTitle(title).replace(/\s+/g, '-');
}

function getAnimeShikimoriId(anime) {
    const raw = anime?.shikimoriId ?? anime?.rawId ?? anime?.shikimori_id ?? anime?.id;
    const match = String(raw ?? '').match(/\d+/);
    return match ? String(Number(match[0])) : '';
}

function getAnimeMalId(anime) {
    const raw = anime?.mal_id ?? anime?.idMal ?? anime?.mal?.id;
    const match = String(raw ?? '').match(/\d+/);
    return match ? String(Number(match[0])) : '';
}

function getAniLibertyExternalIds(release) {
    const ids = {};
    const shiki = release?.shikimori?.id ?? release?.shikimori_id ?? release?.shikimoriId;
    const mal = release?.mal?.id ?? release?.mal_id ?? release?.malId;
    if (shiki != null && String(shiki).match(/\d+/)) ids.shikimori = String(Number(String(shiki).match(/\d+/)[0]));
    if (mal != null && String(mal).match(/\d+/)) ids.mal = String(Number(String(mal).match(/\d+/)[0]));
    return ids;
}

function isRelevantAniLibertyRelease(release, anime) {
    const expectedShiki = getAnimeShikimoriId(anime);
    const expectedMal = getAnimeMalId(anime);
    const actual = getAniLibertyExternalIds(release);
    const comparable = [];
    if (expectedShiki && actual.shikimori) comparable.push(actual.shikimori === expectedShiki);
    if (expectedMal && actual.mal) comparable.push(actual.mal === expectedMal);
    const expectedTitles = [anime?.title_english, anime?.title_ru, anime?.title_raw, anime?.title]
        .map(value => normalizeAniTitle(value)).filter(Boolean);
    if (!expectedTitles.length || !oaReleaseYearMatches(release, anime)) return false;
    const titleMatch = releaseTitleCandidates(release)
        .some(title => expectedTitles.includes(normalizeAniTitle(title)));
    // Exact provider IDs are the strongest match. If a provider links a sequel to a
    // franchise-level Shikimori ID, allow only an exact title match as a safe fallback.
    if (comparable.length && comparable.every(Boolean)) return true;
    return titleMatch;
}

function getAniLibertyReleaseEpisodeCount(release) {
    for (const value of [release?.episodes_total, release?.episodes_count, release?.episodes, release?.episode_count]) {
        const n = Number(typeof value === 'object' ? value?.total ?? value?.count : value);
        if (Number.isFinite(n) && n > 0) return n;
    }
    return null;
}

// Classify only explicit movie/series metadata. Episode count is not a type signal:
// one-episode OVA/specials must not be discarded as films.
function oaContentKind(value) {
    const movieTokens = new Set(['movie','film','фильм','полнометражный','feature film','theatrical']);
    const seriesTokens = new Set(['tv','tv_series','series',' сериал','сериал','ova','ona','special','music']);
    const found = new Set();
    const seen = new Set();
    const typeKeys = /^(kind|type|format|media_type|content_type|anime_kind|release_type|type_name)$/i;
    function visit(node, key = '', depth = 0) {
        if (node == null || depth > 5) return;
        if (typeof node === 'string') {
            if (!typeKeys.test(key) && !/^(kind|type|format|media_type|content_type|anime_kind|release_type|type_name)$/i.test(key)) return;
            const token = node.trim().toLowerCase().replace(/[-_]+/g,' ');
            if (movieTokens.has(token) || /\b(movie|film)\b|фильм|полнометраж/i.test(token)) found.add('movie');
            else if (seriesTokens.has(token) || /\b(tv|series|ova|ona|special)\b|сериал/i.test(token)) found.add('series');
            return;
        }
        if (typeof node !== 'object' || seen.has(node)) return;
        seen.add(node);
        for (const [childKey, child] of Object.entries(node)) visit(child, childKey, depth + 1);
    }
    visit(value);
    return found.size === 1 ? [...found][0] : null;
}

function oaReleaseLooksLikeMovie(release) {
    const explicit = oaContentKind(release);
    if (explicit) return explicit === 'movie';
    const title = releaseTitleCandidates(release).join(' ').toLowerCase();
    if (/(?:^|[\s\[(])(?:movie|film|фильм|полнометражн\w*)(?:$|[\s\])])/i.test(title)) return true;
    return null;
}

function oaSelectedAnimeIsMovie(anime) {
    const kind = oaContentKind(anime);
    if (kind) return kind === 'movie';
    const text = [anime?.kind, anime?.type, anime?.type_name, anime?.media_type].filter(Boolean).join(' ').toLowerCase();
    return /movie|film|фильм|полнометраж/i.test(text);
}

function oaFilterReleasesByContentKind(releases, anime) {
    const selectedIsMovie = oaSelectedAnimeIsMovie(anime);
    return releases.filter(release => {
        const releaseIsMovie = oaReleaseLooksLikeMovie(release);
        // Keep unknown releases rather than accidentally hiding valid sources.
        return releaseIsMovie == null || releaseIsMovie === selectedIsMovie;
    });
}

function filterExactTitleReleasesForSeason(releases, seasonNumber) {
    if (!seasonNumber) return releases;
    const exact = [], unmarked = [];
    for (const release of releases) {
        const seasons = getAniLibertyReleaseSeasonNumbers(release);
        if (seasons.includes(seasonNumber)) exact.push(release);
        else if (!seasons.length) unmarked.push(release);
    }
    // Prefer explicit season matches; retain releases with no season metadata only if no exact season was found.
    return exact.length ? exact : unmarked;
}

async function startWatching(anime) {
    if (!anime || !anime.id) { showToast('Ошибка: аниме не найдено'); return; }
    const request = ++oaRecentRequest;
    currentAnimeForPlayer = anime; currentAniLibertyRelease = null; currentAniLibertyEpisodes = []; currentAniLibertyReleases = []; currentAnimeVostReleases = []; currentDreamersCastReleases = [];
    oaCurrentReleaseLoader = loadAniLibertyRelease; oaSelectedVoiceLabel = 'AniLibria';
    isAniLibertySearchLoading = true;
    isAnimeVostSearchLoading = true;
    isDreamersCastSearchLoading = true;
    selectedVoice = 'AniLiberty';
    const heading = document.getElementById('player-title');
    const list = document.getElementById('player-list');
    if (heading) heading.textContent = 'Выбор плеера';
    if (list) list.innerHTML = '<div class="oa-al-loading">Собираю результаты AniLiberty и проверяю сезон…</div>';
    renderPlayerSelection();
    switchTab('player');
    try {
        // Use titles already present in the selected catalog card. Do not block player opening
        // on an additional Shikimori details request; it could add several seconds.
        const englishTitle = [
            anime.title_english, anime.english_title, anime.titleEnglish,
            anime.titles?.english, anime.titles?.en
        ].map(value => playerText(value, '').trim()).find(Boolean) || '';
        if (request !== oaRecentRequest) return;
        const russianTitle = playerText(anime.title_ru || anime.russian || anime.title || '', '').trim();
        const year = getAnimeReleaseYear(anime);
        const seasonInfo = getAnimeSeasonInfo({ ...anime, title_english: englishTitle || anime.title_english });
        const animeSummary = {
            id: anime.id ?? null,
            shikimori_id: getAnimeShikimoriId(anime) || null,
            mal_id: getAnimeMalId(anime) || null,
            title: playerText(anime.title, ''),
            title_ru: russianTitle,
            title_english: englishTitle,
            title_raw: playerText(anime.title_raw, ''),
            year: year,
            inferred_season: seasonInfo.number,
            kind: anime.kind ?? null,
            status: anime.status ?? null
        };
        let animeRaw = '{}';
        try { animeRaw = JSON.stringify(anime, null, 2) || '{}'; } catch (_) { animeRaw = 'Не удалось сериализовать объект карточки.'; }
        currentAniLibertySearchDiagnostics = { anime: animeSummary, animeRaw: animeRaw.slice(0,16000), seasonNumber: seasonInfo.number, attempts: [] };

        const attempts = [];
        const searchTitles = [
            {label:'английское название',value:englishTitle},
            {label:'русское название',value:russianTitle},
            {label:'оригинальное название',value:playerText(anime.title_raw || anime.title_japanese || anime.japanese_title || '', '').trim()},
            {label:'основное название',value:playerText(anime.title || '', '').trim()}
        ];
        const seenQueries = new Set();
        for (const item of searchTitles) {
            const query = item.value.trim();
            if (query && !seenQueries.has(normalizeAniTitle(query))) {
                seenQueries.add(normalizeAniTitle(query));
                attempts.push({label:item.label,query});
                const slug = makeAniLibertySearchTitle(query);
                if (slug && slug !== query && !seenQueries.has(normalizeAniTitle(slug))) {
                    seenQueries.add(normalizeAniTitle(slug));
                    attempts.push({label:item.label+' (slug)',query:slug});
                }
            }
        }
        if (year && englishTitle) attempts.push({label:'английское название + год',query:`${englishTitle} ${year}`});
        if (!attempts.length) throw new Error('В карточке аниме нет названий для поиска.');

        // AnimeVost has a separate catalog. Keep only exact title matches to avoid offering another season or anime.
        // AnimeVost search runs independently with one best title, so a slow upstream
        // cannot hold the whole player selection behind three sequential requests.
        const animeVostSearch = (async () => {
            const animeVostTitles = [animeSummary.title_ru, animeSummary.title_english, animeSummary.title, animeSummary.title_raw]
                .map(normalizeAniTitle).filter(Boolean);
            const franchiseSearchTitle = value => String(value || '')
                .replace(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/gi, ' ')
                .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s*season\b/gi, ' ')
                .replace(/\bseason\s*\d{1,2}\b/gi, ' ')
                .replace(/(?:первый|второй|третий|четвертый|четвёртый|пятый|шестой|седьмой|восьмой|девятый|десятый)\s+сезон/gi, ' ')
                .replace(/\b\d{1,2}\s*сезон\b/gi, ' ')
                .replace(/\s+(?:2|3|4|5|6|7|8|9|10)\s*$/i, '')
                .replace(/[()\[\]]/g, ' ')
                .replace(/\s+/g, ' ').trim();
            const queries = [...new Set([
                russianTitle,
                franchiseSearchTitle(russianTitle),
                englishTitle,
                franchiseSearchTitle(englishTitle),
                animeSummary.title,
                year && englishTitle ? `${franchiseSearchTitle(englishTitle)} ${year}` : ''
            ].map(x => String(x || '').trim()).filter(Boolean))].slice(0, 6);
            if (!queries.length || !animeVostTitles.length) return [];
            const found = new Map();
            const normalizeAnimeVostNames = value => String(value || '').split(/[\\/|]/)
                .map(part => normalizeAniTitle(part.replace(/\[[^\]]*\]/g, '')))
                .filter(Boolean);
            const normalizeAnimeVostFranchise = value => normalizeAniTitle(value)
                .replace(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/g, ' ')
                .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s*season\b/g, ' ')
                .replace(/\bseason\s*\d{1,2}\b/g, ' ')
                .replace(/\b(?:part|cour)\s*\d{1,2}\b/g, ' ')
                .replace(/\b(?:первый|второй|третий|четвертый|четвёртый|пятый)\s+сезон\b/g, ' ')
                .replace(/\b\d{1,2}\s*сезон\b/g, ' ')
                .replace(/\s+(?:2|3|4|5|6|7|8|9|10)$/, ' ')
                .replace(/\s+/g, ' ').trim();
            const matchesAnimeVostTitle = title => {
                const candidates = normalizeAnimeVostNames(title);
                if (candidates.some(candidate => animeVostTitles.includes(candidate))) return true;
                const expectedBases = animeVostTitles.map(normalizeAnimeVostFranchise).filter(Boolean);
                return candidates.some(candidate => expectedBases.includes(normalizeAnimeVostFranchise(candidate)));
            };
            const results = await Promise.allSettled(queries.map(async query => {
                const response = await oaApiFetch(`https://onika-api-edge.support-onikaanime.workers.dev/api/animevost/search?query=${encodeURIComponent(query)}`, {
                    headers:{Accept:'application/json'}, signal:AbortSignal.timeout(12000)
                });
                if (!response.ok) throw new Error(`AnimeVost HTTP ${response.status}`);
                return response.json();
            }));
            results.forEach((result,index) => {
                if (result.status !== 'fulfilled') {
                    oaDebug('animevost_search_error',{query:queries[index],message:String(result.reason?.message || result.reason)});
                    return;
                }
                const payload = result.value;
                const items = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.response) ? payload.response : Array.isArray(payload?.response?.items) ? payload.response.items : Array.isArray(payload) ? payload : [];
                for (const item of items.slice(0, 40)) {
                    const id = Number(item?.id);
                    const title = playerText(item?.title, '').trim();
                    if (!Number.isSafeInteger(id) || id <= 0 || !title || !matchesAnimeVostTitle(title)) continue;
                    // AnimeVost titles without an explicit season marker are season 1.
                    // Keep only the season represented by the currently selected Shikimori entry.
                    const requestedSeason = seasonInfo.number || 1;
                    const releaseSeason = seasonNumberFromText(title) || 1;
                    if (releaseSeason !== requestedSeason) continue;
                    const episodeRange = title.match(/\[(?:\d+\s*[-–]\s*)?(\d+)\s+из\s+(\d+)\]/i);
                    const episodesCount = episodeRange ? Number(episodeRange[2]) : null;
                    const release = {...item, id, name:title, title, episodes_count:episodesCount, year:item.year ?? null, source:'animevost'};
                    if (!oaReleaseYearMatches(release, animeSummary)) continue;
                    if (!found.has(id)) found.set(id, release);
                }
            });
            return [...found.values()];
        })();

        // Process AnimeVost independently: its result must remain available even if AniLiberty fails.
        void animeVostSearch.then(releases => {
            if (request !== oaRecentRequest) return;
            currentAnimeVostReleases = oaFilterReleasesByContentKind(releases, anime);
        }).catch(error => {
            oaDebug('animevost_search_error',{message:String(error?.message || error)});
        }).finally(() => {
            if (request !== oaRecentRequest) return;
            isAnimeVostSearchLoading = false;
            renderPlayerSelection();
            if (document.getElementById('screen-voice')?.classList.contains('active')) renderVoiceSelection();
        });
        const dreamersTitles=[
            englishTitle,russianTitle,anime.title_raw,anime.title,anime.title_japanese,
            anime.titles?.english,anime.titles?.en,anime.titles?.russian,anime.titles?.ru,
            anime.titles?.japanese,anime.titles?.ja,anime.japanese_title,anime.english_title,
            ...(Array.isArray(anime.english) ? anime.english : []),
            ...(Array.isArray(anime.synonyms) ? anime.synonyms : [])
        ].flat().filter(value=>typeof value==='string'&&value.trim());
        void searchDreamersCast(anime,dreamersTitles,AbortSignal.timeout(15000)).then(releases=>{
            if(request!==oaRecentRequest)return;
            currentDreamersCastReleases=oaFilterReleasesByContentKind(releases,anime);
        }).catch(error=>oaDebug('dreamerscast_search_error',{message:String(error?.message||error)})).finally(()=>{
            if(request!==oaRecentRequest)return;
            isDreamersCastSearchLoading=false;
            renderPlayerSelection();
            if(document.getElementById('screen-voice')?.classList.contains('active'))renderVoiceSelection();
        });
        const settledSearches = await Promise.allSettled(attempts.map(async attempt => {
            const data = await aniLibertyRequest('/app/search/releases?query=' + encodeURIComponent(attempt.query), AbortSignal.timeout(10000));
            return {attempt, data};
        }));
        if (request !== oaRecentRequest) return;
        const unique = new Map();
        settledSearches.forEach((result,index) => {
            const attempt = attempts[index];
            const diagnostic = { ...attempt, count: 0, rawText: '', error: '' };
            currentAniLibertySearchDiagnostics.attempts.push(diagnostic);
            if (result.status !== 'fulfilled') {
                diagnostic.error = String(result.reason?.message || result.reason || 'Ошибка запроса');
                diagnostic.rawText = `Ошибка запроса: ${diagnostic.error}`;
                return;
            }
            const data = result.value.data;
            let rawText = ''; try { rawText = JSON.stringify(data, null, 2) || 'null'; } catch (_) { rawText = String(data); }
            diagnostic.rawText = rawText.slice(0,18000) + (rawText.length>18000 ? '\n… (ответ обрезан в диагностике)' : '');
            const releases = getAniLibertyReleaseList(data).filter(item => item && typeof item === 'object');
            diagnostic.count = releases.length;
            for (const release of releases) {
                const key = getAniLibertyReleaseKey(release);
                if (key == null) continue;
                const mapKey = String(key);
                if (unique.has(mapKey)) {
                    const existing = unique.get(mapKey);
                    if (!existing.__oaSearchSources.includes(attempt.label)) existing.__oaSearchSources.push(attempt.label);
                } else {
                    unique.set(mapKey, { ...release, __oaSearchSources: [attempt.label] });
                }
            }
        });
        const allSearchCandidates = [...unique.values()];
        const relevantReleases = allSearchCandidates.filter(release => isRelevantAniLibertyRelease(release, animeSummary));
        currentAniLibertyReleases = filterExactTitleReleasesForSeason(
            oaFilterReleasesByContentKind(relevantReleases, anime),
            seasonInfo.number
        );
        // AnimeVost resolves independently. Do not erase its results when AniLiberty finishes later.
        if (request !== oaRecentRequest) return;
        currentAniLibertySearchDiagnostics.totalCandidates = allSearchCandidates.length;
        currentAniLibertySearchDiagnostics.rejectedCandidates = allSearchCandidates.length - currentAniLibertyReleases.length;
        // AniLiberty failure must not abort the independent AnimeVost lookup.
        selectedPlayerId = 'hls';
        isAniLibertySearchLoading = false;
        renderPlayerSelection();

    } catch (error) {
        if (request !== oaRecentRequest) return;
        isAniLibertySearchLoading = false;
        oaDebug('aniliberty_search_error',{message:String(error?.message || error)});
        // Keep the screen in loading state while AnimeVost is still being checked.
        renderPlayerSelection();
    }
}

async function openAlternativeAnimeSearch(provider) {
    const anime = currentAnimeForPlayer;
    if (!anime || provider !== 'kinopoisk') return;
    const title = playerText(
        anime.title_ru || anime.russian || anime.title || anime.title_english || anime.english_title || '',
        ''
    ).trim();
    if (!title) {
        showToast('Не удалось определить название аниме для поиска');
        return;
    }

    // Open a tab synchronously so the browser does not block it during the API request.
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
        showToast('Разреши всплывающие окна для открытия Кинопоиска');
        return;
    }
    try {
        const query = new URLSearchParams({ title });
        const year = getAnimeReleaseYear(anime);
        if (year) query.set('year', String(year));
        const response = await oaApiFetch(`${BACKEND_URL}/api/kinopoisk/search?${query.toString()}`, {
            headers: { Accept: 'application/json' }
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        const results = Array.isArray(payload?.results) ? payload.results : [];
        const expected = [anime.title_ru, anime.russian, anime.title, anime.title_english, anime.english_title]
            .map(normalizeAniTitle).filter(Boolean);
        const ranked = results.map(item => {
            const names = [item.name, item.alternativeName, item.enName].map(normalizeAniTitle).filter(Boolean);
            const exact = names.some(name => expected.includes(name));
            const sameYear = !year || Number(item.year) === Number(year);
            return { item, score: (exact ? 100 : 0) + (sameYear ? 20 : 0) };
        }).sort((a, b) => b.score - a.score);
        const best = ranked[0];
        if (!best || best.score < 100 || (ranked[1] && ranked[1].score === best.score)) {
            tab.close();
            showToast('Точная карточка на Кинопоиске не найдена. Открываю поиск.');
            window.open('https://www.kinopoisk.ru/index.php?kp_query=' + encodeURIComponent(title), '_blank', 'noopener,noreferrer');
            return;
        }
        const item = best.item;
        const path = item.isSeries || ['tv-series', 'animated-series'].includes(item.type) ? 'series' : 'film';
        tab.location.href = `https://www.kinopoisk.ru/${path}/${encodeURIComponent(item.id)}/`;
    } catch (error) {
        tab.close();
        console.error('Kinopoisk API search failed:', error);
        showToast('Не удалось получить ID Кинопоиска. Открываю обычный поиск.');
        window.open('https://www.kinopoisk.ru/index.php?kp_query=' + encodeURIComponent(title), '_blank', 'noopener,noreferrer');
    }
}

async function oaYummyRequest(path, requestSignal) {
    const response = await oaApiFetch(path, {
        headers:{Accept:'application/json'},
        signal:requestSignal || AbortSignal.timeout(15000)
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
        const code = payload?.error || `HTTP ${response.status}`;
        throw new Error(code === 'yummy_not_configured' ? 'YummyAnime не настроен на сервере'
            : code === 'yummy_auth_failed' ? 'YummyAnime отклонил X-Application'
            : code === 'yummy_upstream_error' ? 'YummyAnime временно не отвечает'
            : String(code));
    }
    if (!payload || payload.error) throw new Error('YummyAnime вернул некорректный ответ');
    return payload;
}

function oaYummyIframeUrl(raw) {
    try {
        const url = new URL(String(raw || '').startsWith('//') ? `https:${raw}` : String(raw || ''));
        const host = url.hostname.toLowerCase();
        const allowed = host === 'yummyani.me' || host.endsWith('.yummyani.me') ||
            /^kodik\.(info|biz|cc|site|to|tv|ws|online)$/.test(host);
        return url.protocol === 'https:' && allowed ? url.href : '';
    } catch (_) { return ''; }
}

let oaYummyEpisodesActive = false;

async function openYummyAnimeSource() {
    oaYummyEpisodesActive = false;
    const container = document.getElementById('player-list');
    const anime = currentAnimeForPlayer;
    const shikiId = getAnimeShikimoriId(anime);
    if (!container || !anime || !shikiId) {
        showToast('Не удалось определить Shikimori ID для YummyAnime');
        return;
    }
    const requestId = ++oaRecentRequest;
    container.replaceChildren();
    const loading = document.createElement('div');
    loading.className = 'oa-al-loading';
    loading.textContent = 'Ищем аниме в YummyAnime…';
    container.appendChild(loading);
    try {
        const queries = [...new Set([
            anime?.title_ru || anime?.russian,
            anime?.title_english || anime?.english_title,
            anime?.title
        ].map(value => String(value || '').trim()).filter(Boolean))].slice(0, 3);
        let match = null;
        for (const query of queries) {
            const payload = await oaYummyRequest(`/api/yummy/search?q=${encodeURIComponent(query)}`);
            const items = Array.isArray(payload?.response) ? payload.response : [];
            match = items.find(item => Number(item?.remote_ids?.shikimori_id) === Number(shikiId));
            if (!match) {
                const expectedTitles = [...new Set([
                    anime?.title_ru, anime?.russian, anime?.title_english, anime?.english_title,
                    anime?.title, anime?.title_raw, getAnimeJapaneseTitle(anime)
                ].map(normalizeAniTitle).filter(Boolean))];
                const normalizeBase = value => normalizeAniTitle(value)
                    .replace(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/g, ' ')
                    .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s*season\b/g, ' ')
                    .replace(/\bseason\s*\d{1,2}\b/g, ' ')
                    .replace(/\b(?:part|cour)\s*\d{1,2}\b/g, ' ')
                    .replace(/\s+(?:2|3|4|5|6|7|8|9|10)$/, ' ')
                    .replace(/\s+/g, ' ').trim();
                const expectedBases = expectedTitles.map(normalizeBase).filter(Boolean);
                const expectedYear = getAnimeReleaseYear(anime);
                const expectedSeason = getAnimeSeasonInfo(anime).number;
                match = items.find(item => {
                    const rawTitle = item?.title || item?.name || '';
                    const title = normalizeAniTitle(rawTitle);
                    const itemYear = Number(item?.year) || null;
                    if (expectedYear && itemYear && expectedYear !== itemYear) return false;
                    const itemSeason = Number(item?.season) || null;
                    if (expectedSeason && itemSeason && expectedSeason !== itemSeason) return false;
                    if (expectedTitles.includes(title)) return true;
                    return Boolean(expectedSeason && itemSeason === expectedSeason &&
                        expectedBases.includes(normalizeBase(rawTitle)));
                }) || null;
            }
            if (match) break;
        }
        if (requestId !== oaRecentRequest) return;
        if (!match?.anime_id) throw new Error('Точное совпадение по Shikimori ID не найдено');
        const videoPayload = await oaYummyRequest(`/api/yummy/anime/${encodeURIComponent(match.anime_id)}/videos`);
        if (requestId !== oaRecentRequest) return;
        const videos = Array.isArray(videoPayload?.response) ? videoPayload.response : [];
        const voices = new Map();
        for (const video of videos) {
            const number = String(video?.number ?? '').trim();
            const dubbing = String(video?.data?.dubbing || '').trim();
            const iframe = oaYummyIframeUrl(video?.iframe_url);
            if (!number || !dubbing || !iframe || /alloha/i.test(iframe)) continue;
            if (!voices.has(dubbing)) voices.set(dubbing, new Map());
            const episodes = voices.get(dubbing);
            if (!episodes.has(number)) episodes.set(number, iframe);
        }
        if (!voices.size) throw new Error('Для этого тайтла не найдены поддерживаемые озвучки');
        ensureAniLibertyPlayerStyles();
        container.classList.add('oa-yummy-results');
        const renderVoices = () => {
            const screenBack = document.querySelector('#screen-player .oa-flow-back');
            if (screenBack) {
                screenBack.textContent = '← Назад';
                screenBack.onclick = event => {
                    event.preventDefault();
                    oaYummyEpisodesActive = false;
                    container.classList.remove('oa-yummy-results');
                    renderPlayerSelection();
                };
            }
            const heading = document.createElement('div');
            heading.className = 'oa-al-release oa-yummy-heading';
            const title = document.createElement('strong');
            title.textContent = match.title || 'YummyAnime';
            const summary = document.createElement('div');
            summary.className = 'oa-al-muted';
            summary.textContent = `Доступно озвучек: ${voices.size} · выбери озвучку`;
            heading.append(title,summary);
            const list = document.createElement('div');
            list.className = 'oa-yummy-episode-list';
            for (const [dubbing, episodes] of [...voices.entries()].sort((a,b) => a[0].localeCompare(b[0],'ru'))) {
                const card = document.createElement('button');
                card.type = 'button';
                card.className = 'oa-yummy-voice-card';
                const name = document.createElement('strong');
                name.textContent = dubbing;
                const count = document.createElement('span');
                count.textContent = `${episodes.size} ${episodes.size === 1 ? 'серия' : episodes.size < 5 ? 'серии' : 'серий'}`;
                const arrow = document.createElement('span');
                arrow.className = 'oa-yummy-voice-arrow';
                arrow.textContent = '›';
                card.append(name,count,arrow);
                card.addEventListener('click', () => renderVoiceEpisodes(dubbing, episodes));
                list.appendChild(card);
            }
            container.replaceChildren(heading,list);
        };
        const renderVoiceEpisodes = (dubbing, episodes) => {
            const episodesScreen = document.getElementById('episodes-list');
            const releaseName = document.getElementById('oa-release-name');
            const voiceText = document.getElementById('selected-voice-text');
            const playerText = document.getElementById('selected-player-text');
            if (!episodesScreen) return;
            if (releaseName) releaseName.textContent = match.title || 'YummyAnime';
            if (voiceText) voiceText.textContent = dubbing;
            if (playerText) playerText.textContent = 'YummyAnime';
            const screenBack = document.querySelector('#screen-episodes .oa-flow-back');
            if (screenBack) {
                screenBack.textContent = '← Все озвучки';
                screenBack.onclick = event => {
                    event.preventDefault();
                    oaYummyEpisodesActive = false;
                    switchTab('player');
                    container.classList.add('oa-yummy-results');
                    renderVoices();
                };
            }
            oaYummyEpisodesActive = true;
            episodesScreen.replaceChildren();
            const count = document.createElement('p');
            count.className = 'oa-al-muted oa-yummy-native-count';
            count.textContent = `Доступно серий: ${episodes.size}`;
            episodesScreen.appendChild(count);
            const sorted = [...episodes.entries()].sort((a,b) => Number(a[0])-Number(b[0]));
            for (const [number, iframe] of sorted) {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'oa-al-episode-tile oa-yummy-native-episode';
                button.textContent = number;
                button.setAttribute('aria-label', `Серия ${number}`);
                button.addEventListener('click', () => oaOpenYummyIframe(iframe, number, dubbing));
                episodesScreen.appendChild(button);
            }
            switchTab('episodes');
        };
        renderVoices();
    } catch (error) {
        if (requestId !== oaRecentRequest) return;
        const message = document.createElement('div');
        message.className = 'oa-al-empty';
        message.textContent = `YummyAnime: ${error?.message || 'не удалось загрузить озвучки'}.`;
        const retry = oaFlowCard('↻','Повторить поиск','Повторить запрос к YummyAnime',openYummyAnimeSource);
        container.replaceChildren(message,retry);
        oaDebug('yummy_error',{message:String(error?.message || error)});
    }
}

function oaOpenYummyIframe(src, episodeNumber, dubbing) {
    const safeUrl = oaYummyIframeUrl(src);
    const stage = document.getElementById('watch-player-container');
    if (!safeUrl || !stage) {
        showToast('Не удалось открыть плеер YummyAnime');
        return;
    }
    ++oaRecentRequest;
    oaWatchBackTab = 'player';
    disposeAniLibertyPlayer({keepFullscreen:true});
    switchTab('watch');
    const frame = document.createElement('iframe');
    frame.title = `YummyAnime · серия ${episodeNumber} · ${dubbing}`;
    frame.src = safeUrl;
    frame.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.style.cssText = 'display:block;width:100%;height:100%;min-height:70dvh;border:0;background:#000';
    stage.replaceChildren(frame);
    oaActivePlayer = {destroy(){frame.src='about:blank';frame.remove();}};
}

function renderPlayerSelection() {
    const container = document.getElementById('player-list');
    if (!container) return;
    const screenBack = document.querySelector('#screen-player .oa-flow-back');
    if (screenBack) {
        screenBack.textContent = '← Назад';
        screenBack.onclick = event => {
            event.preventDefault();
            switchTab('detail');
        };
    }
    container.replaceChildren();
    if (!currentAnimeForPlayer) return;

    if (currentAniLibertyReleases.length || currentAnimeVostReleases.length || currentDreamersCastReleases.length) {
        container.append(oaFlowCard('▶', 'OnikaPlayer', 'Встроенный плеер', () => switchTab('voice')));
    } else if (isAniLibertySearchLoading || isAnimeVostSearchLoading || isDreamersCastSearchLoading) {
        const loading = document.createElement('div');
        loading.className = 'oa-al-loading';
        loading.textContent = 'Ищем доступные релизы…';
        container.appendChild(loading);
    } else {
        const empty = document.createElement('div');
        empty.className = 'oa-al-empty';
        empty.textContent = 'Для этого аниме не найдены доступные озвучки.';
        container.appendChild(empty);
    }

    const alternative = document.createElement('section');
    alternative.className = 'oa-al-alternative';
    alternative.style.cssText = 'margin-top:22px;padding-top:16px;border-top:1px solid rgba(255,255,255,.12)';
    const heading = document.createElement('h3');
    heading.textContent = 'Альтернативный вариант';
    heading.style.cssText = 'margin:0 0 7px;font-size:16px;font-weight:700';
    const note = document.createElement('p');
    note.textContent = 'Альтернативный просмотр не продвигает ваш прогресс на сайте.';
    note.style.cssText = 'margin:0 0 12px;font-size:12px;line-height:1.45;opacity:.72';
    alternative.append(heading, note);
    alternative.append(
        oaFlowCard('Y', 'YummyAnime', 'Поиск серий и вариантов озвучки', openYummyAnimeSource),
        oaFlowCard('↗', 'Кинопоиск', 'Найти это аниме на Кинопоиске', () => openAlternativeAnimeSearch('kinopoisk'))
    );
    container.appendChild(alternative);
}

let oaEpisodeStatus = '';
let oaEpisodeError = '';
async function loadAniLibertyRelease(release) {
    oaCurrentReleaseLoader = loadAniLibertyRelease;
    oaSelectedVoiceLabel = 'AniLibria';
    const key = getAniLibertyReleaseKey(release);
    if (key == null) { showToast('Не удалось определить релиз'); return; }
    const request = ++oaRecentRequest;
    currentAniLibertyRelease = release;
    currentAniLibertyEpisodes = [];
    oaEpisodeError = '';
    oaEpisodeStatus = 'loading';
    const context = document.getElementById('oa-release-name');
    if (context) context.textContent = getAniLibertyReleaseTitle(release);
    selectedVoice = 'AniLibria'; selectedPlayer = 'OnikaPlayer'; oaSelectedVoiceLabel = 'AniLibria';
    switchTab('episodes'); renderEpisodesSelection();
    try {
        const data = await aniLibertyRequest('/anime/releases/' + encodeURIComponent(String(key)));
        if (request !== oaRecentRequest) return;
        currentAniLibertyRelease = data?.data ?? data;
        currentAniLibertyEpisodes = getAniLibertyEpisodes(currentAniLibertyRelease);
        oaEpisodeStatus = '';
    } catch (error) {
        if (request !== oaRecentRequest) return;
        oaEpisodeError = String(error?.message || 'Неизвестная ошибка').slice(0, 180);
        oaEpisodeStatus = 'error';
    }
    renderEpisodesSelection();
}


async function animeVostRequest(path, signal) {
    const response = await oaApiFetch(new URL(path, 'https://onika-api-edge.support-onikaanime.workers.dev'), {signal, headers:{Accept:'application/json'}});
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`AnimeVost вернул не JSON (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(`AnimeVost: HTTP ${response.status}`);
    return data;
}

function normalizeAnimeVostPlaylist(payload) {
    const rows = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.response) ? payload.response : Array.isArray(payload?.response?.data) ? payload.response.data : Array.isArray(payload) ? payload : [];
    return rows.map((row,index) => {
        const normalizeMediaUrl = value => {
            if (typeof value !== 'string' || !value.trim()) return '';
            try {
                const url = new URL(value.trim().replace(/^http:\/\//i,'https://'));
                if (url.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)*animetop\.info$/i.test(url.hostname) || url.username || url.password || url.port) return '';
                return url.href;
            } catch { return ''; }
        };
        const hd = normalizeMediaUrl(row?.hd);
        const std = normalizeMediaUrl(row?.std);
        const episode = {ordinal: index + 1, title: playerText(row?.name, `Серия ${index+1}`)};
        if (hd) episode.mp4_720 = hd;
        if (std) episode.mp4_480 = std;
        const match = String(row?.name || '').match(/(?:серия|episode|ep\.?|#)\s*(\d+)/i);
        if (match) episode.ordinal = Number(match[1]);
        return episode;
    }).filter(episode => episode.mp4_720 || episode.mp4_480)
      .sort((a,b) => a.ordinal - b.ordinal);
}

async function loadAnimeVostEpisodes(release, signal) {
    const key = Number(release?.id);
    if (!Number.isSafeInteger(key) || key <= 0) throw new Error('Некорректный ID AnimeVost');
    const payload = await animeVostRequest('/api/animevost/release/' + encodeURIComponent(String(key)), signal);
    const episodes = normalizeAnimeVostPlaylist(payload);
    if (!episodes.length) throw new Error('AnimeVost не вернул доступных видеофайлов для серий');
    return episodes;
}

async function dreamersCastRequest(path, signal) {
    const url = new URL(path, 'https://onika-api-edge.support-onikaanime.workers.dev');
    const response = await oaApiFetch(url, {signal, headers:{Accept:'application/json'}});
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { throw new Error(`DreamersCast вернул не JSON (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(data?.error || `DreamersCast HTTP ${response.status}`);
    return data;
}
async function loadDreamersCastRelease(release) {
    oaCurrentReleaseLoader = loadDreamersCastRelease;
    oaSelectedVoiceLabel = 'DreamersCast';
    const request = ++oaRecentRequest;
    const syntheticRelease = {id:release.url,alias:'dreamerscast_'+release.url,name:playerText(release.russian || release.original,'DreamersCast'),source:'dreamerscast'};
    currentAniLibertyRelease = syntheticRelease;
    currentAniLibertyEpisodes = [];
    oaEpisodeError = ''; oaEpisodeStatus = 'loading';
    const context=document.getElementById('oa-release-name'); if(context)context.textContent=syntheticRelease.name;
    selectedVoice='DreamersCast'; selectedPlayer='OnikaPlayer';
    switchTab('episodes'); renderEpisodesSelection();
    try {
        const payload=await dreamersCastRequest('/api/dreamerscast/episodes?path='+encodeURIComponent(release.url),AbortSignal.timeout(15000));
        if(request!==oaRecentRequest)return;
        currentAniLibertyEpisodes=Array.isArray(payload?.episodes)?payload.episodes:[];
        if(!currentAniLibertyEpisodes.length)throw new Error('DreamersCast не вернул серии с поддерживаемым видеопотоком');
        oaEpisodeStatus='';
    } catch(error) {
        if(request!==oaRecentRequest)return;
        oaEpisodeError=String(error?.message||'Неизвестная ошибка').slice(0,180);
        oaEpisodeStatus='error';
    }
    renderEpisodesSelection();
}
async function searchDreamersCast(anime, titles, signal) {
    const normalizeBase=value=>normalizeAniTitle(value)
        .replace(/\b(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/g,' ')
        .replace(/\b\d{1,2}(?:st|nd|rd|th)?\s*season\b/g,' ')
        .replace(/\b(?:part|cour)\s*\d{1,2}\b/g,' ')
        .replace(/\s+(?:2|3|4|5|6|7|8|9|10)$/,' ')
        .replace(/\s+/g,' ').trim();
    const expected=[...new Set(titles.map(normalizeAniTitle).filter(Boolean))];
    const expectedBases=expected.map(normalizeBase).filter(Boolean);
    const queries=[...new Set(titles.map(v=>String(v||'').trim()).filter(Boolean))].slice(0,8);
    const unique=new Map();
    const scoreTitle=value=>{
        const candidate=normalizeAniTitle(value);
        if(!candidate)return 0;
        let score=0;
        for(const name of expected){
            if(candidate===name)score=Math.max(score,3);
            else if(candidate.startsWith(name)||name.startsWith(candidate))score=Math.max(score,2);
            else if(candidate.includes(name)||name.includes(candidate))score=Math.max(score,1);
        }
        const base=normalizeBase(candidate);
        if(expectedBases.includes(base))score=Math.max(score,2);
        return score;
    };
    // Match DreamersCast's own client behaviour: search title aliases one at a time
    // and accept ranked partial title matches, not only identical normalized strings.
    for(const query of queries){
        if(signal?.aborted)throw signal.reason||new DOMException('Aborted','AbortError');
        try{
            const payload=await dreamersCastRequest('/api/dreamerscast/search?query='+encodeURIComponent(query),signal);
            const ranked=(payload.releases||[]).map(release=>({
                release,
                score:Math.max(scoreTitle(release.russian),scoreTitle(release.original))
            })).filter(item=>item.score>0).sort((x,y)=>y.score-x.score);
            for(const item of ranked){
                const release=item.release;
                const season=seasonNumberFromText([release.russian,release.original,release.season].join(' '));
                const requested=getAnimeSeasonInfo(anime).number;
                if(requested&&season&&requested!==season)continue;
                if(release.url&&!unique.has(release.url)){
                    unique.set(release.url,{...release,episodes_count:Number(release.currentSeries)||Number(release.series)||null,source:'dreamerscast',_matchScore:item.score});
                }
            }
            if([...unique.values()].some(release=>release._matchScore>=2))break;
        }catch(error){
            oaDebug('dreamerscast_search_error',{query,message:String(error?.message||error)});
        }
    }
    const result=[...unique.values()].sort((x,y)=>y._matchScore-x._matchScore);
    oaDebug('dreamerscast_search_complete',{queries:queries.length,matches:result.length,animeId:anime?.id||null,titles:expected.slice(0,8)});
    return result;
}

async function loadAnimeVostRelease(release) {
    oaCurrentReleaseLoader = loadAnimeVostRelease;
    oaSelectedVoiceLabel = 'AnimeVost';
    const key = Number(release?.id);
    if (!Number.isSafeInteger(key) || key <= 0) { showToast('Не удалось определить релиз AnimeVost'); return; }
    const request = ++oaRecentRequest;
    const syntheticRelease = {id:key, alias:'animevost_' + key, name:playerText(release?.name || release?.title,'AnimeVost'), source:'animevost'};
    currentAniLibertyRelease = syntheticRelease;
    currentAniLibertyEpisodes = [];
    oaEpisodeError = '';
    oaEpisodeStatus = 'loading';
    const context = document.getElementById('oa-release-name');
    if (context) context.textContent = getAniLibertyReleaseTitle(syntheticRelease);
    selectedVoice = 'AnimeVost'; selectedPlayer = 'OnikaPlayer';
    switchTab('episodes'); renderEpisodesSelection();
    try {
        const episodes = await loadAnimeVostEpisodes(release);
        if (request !== oaRecentRequest) return;
        currentAniLibertyRelease = syntheticRelease;
        currentAniLibertyEpisodes = episodes;
        oaEpisodeStatus = '';
    } catch (error) {
        if (request !== oaRecentRequest) return;
        oaEpisodeError = String(error?.message || 'Неизвестная ошибка').slice(0,180);
        oaEpisodeStatus = 'error';
    }
    renderEpisodesSelection();
}

function renderEpisodesSelection() {
    if (oaYummyEpisodesActive) return;
    const vt = document.getElementById('selected-voice-text'); if (vt) vt.textContent = oaSelectedVoiceLabel;
    const pt = document.getElementById('selected-player-text'); if (pt) pt.textContent = 'OnikaPlayer';
    const c = document.getElementById('episodes-list');
    if (!c) return;
    if (oaEpisodeStatus === 'loading') { c.innerHTML = '<div class="oa-al-loading">Загружаем серии…</div>'; return; }
    if (oaEpisodeStatus === 'error') {
        const error = document.createElement('div');
        error.className = 'oa-al-error';
        error.textContent = 'Не удалось загрузить серии. ' + (oaEpisodeError || 'Попробуйте ещё раз.');
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'oa-al-retry';
        retry.textContent = 'Повторить загрузку';
        retry.addEventListener('click', () => {
            if (currentAniLibertyRelease) void oaCurrentReleaseLoader(currentAniLibertyRelease);
        });
        c.replaceChildren(error, retry);
        return;
    }
    if (!currentAniLibertyEpisodes.length) {
        c.innerHTML = '<div class="oa-al-empty">Серии не загружены. Вернитесь и выберите озвучку.</div>';
        return;
    }
    c.replaceChildren();
    currentAniLibertyEpisodes.forEach((episode, index) => {
        const ordinal = episode.ordinal ?? episode.episode ?? episode.number ?? index + 1;
        const streams = getAniLibertyStreams(episode);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'oa-al-episode-tile';
        const savedEpisode = oaSaved(oaEpisodeKey(currentAnimeForPlayer, currentAniLibertyRelease, ordinal));
        const completedEpisode = Boolean(savedEpisode?.done);
        button.textContent = `${completedEpisode ? '✓ ' : ''}${ordinal}`;
        button.classList.toggle('oa-episode-done', completedEpisode);
        button.setAttribute('aria-label', `Серия ${ordinal}${completedEpisode ? ', просмотрена' : ''}`);
        button.disabled = !streams.length;
        if (streams.length) button.addEventListener('click', () => openAniLibertyPlayer(streams, ordinal, episode));
        c.appendChild(button);
    });
}


// Keep only the first Shikimori screenshot (original and thumbnail of the same frame).
const oaContinueFrames = new Map();
function oaFirstContinueFrame(id) {
    if (!id) return Promise.resolve([]);
    const existing = oaContinueFrames.get(id);
    if (existing && existing.until > Date.now()) return existing.promise;
    const entry = {until:Infinity};
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    entry.promise = (async () => {
        try {
            const body = await API_Shikimori.request(`/animes/${encodeURIComponent(id)}/screenshots`, controller.signal);
            const data = body?.data ?? body;
            const frame = (Array.isArray(data) ? data : data?.screenshots)?.[0];
            const urls = (typeof frame === 'string' ? [frame] : [frame?.original, frame?.preview]).map(safeUrl).filter(Boolean);
            entry.until = Date.now() + (urls.length ? 30 * 60000 : 60000);
            return [...new Set(urls)];
        } catch (_) {
            entry.until = Date.now() + 60000;
            return [];
        } finally { clearTimeout(timer); }
    })();
    oaContinueFrames.set(id, entry);
    return entry.promise;
}

let oaHistoryFromHome = false;
function openOaHomeHistory() {
    if (!oaRequireAccount()) return;
    oaHistoryFromHome = true;
    switchTab('history');
}
function goBackFromOaHistory() {
    const target = oaHistoryFromHome ? 'home' : 'profile';
    oaHistoryFromHome = false;
    switchTab(target);
    if (target === 'home') startSlideShow();
}
function oaHistoryRows() {
    const seen = new Set();
    return Object.values(oaProgress()).filter(row => row?.animeId && row.title && row.releaseKey != null)
        .sort((a, b) => Number(b.updated || 0) - Number(a.updated || 0))
        .filter(row => {
            const key = JSON.stringify([String(row.animeId), String(row.releaseKey), String(row.ordinal)]);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        }).slice(0, 200);
}

function oaHistoryInPeriod(stamp, period) {
    if (period === 'all') return true;
    const time = Number(stamp);
    if (!Number.isFinite(time) || time <= 0) return false;
    const days = period === '7' ? 7 : 30;
    return time >= Date.now() - days * 86400000;
}

function oaHistorySetView(view) {
    window.oaHistoryView = ['recent','watching','completed'].includes(view) ? view : 'recent';
    renderOaHistoryDashboard();
}

function oaHistoryCloseDropdowns(except = '') {
    document.querySelectorAll('#screen-history [data-history-dropdown]').forEach(dropdown => {
        if (dropdown.dataset.historyDropdown === except) return;
        const trigger = dropdown.querySelector('.oa-history-select-trigger');
        const menu = dropdown.querySelector('.oa-history-select-menu');
        trigger?.setAttribute('aria-expanded', 'false');
        if (menu) menu.hidden = true;
    });
}

function oaHistoryToggleDropdown(key) {
    const dropdown = document.querySelector(`#screen-history [data-history-dropdown="${key}"]`);
    if (!dropdown) return;
    const trigger = dropdown.querySelector('.oa-history-select-trigger');
    const menu = dropdown.querySelector('.oa-history-select-menu');
    if (!trigger || !menu) return;
    const opening = trigger.getAttribute('aria-expanded') !== 'true';
    oaHistoryCloseDropdowns(key);
    trigger.setAttribute('aria-expanded', String(opening));
    menu.hidden = !opening;
    if (opening) {
        const selected = menu.querySelector('[aria-selected="true"]') || menu.querySelector('[role="option"]');
        selected?.focus({ preventScroll: true });
    }
}

function oaHistoryChooseFilter(key, value) {
    const dropdown = document.querySelector(`#screen-history [data-history-dropdown="${key}"]`);
    if (!dropdown) return;
    const option = dropdown.querySelector(`[role="option"][data-value="${value}"]`);
    if (!option) return;
    dropdown.querySelectorAll('[role="option"]').forEach(item => {
        item.setAttribute('aria-selected', String(item === option));
    });
    const label = dropdown.querySelector('[data-history-selected]');
    if (label) label.textContent = option.textContent.trim();
    oaHistoryCloseDropdowns();
    oaHistorySetFilter(key, value);
    dropdown.querySelector('.oa-history-select-trigger')?.focus({ preventScroll: true });
}

if (!window.oaHistoryDropdownEventsBound) {
    window.oaHistoryDropdownEventsBound = true;
    document.addEventListener('pointerdown', event => {
        if (!event.target.closest('#screen-history [data-history-dropdown]')) oaHistoryCloseDropdowns();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') oaHistoryCloseDropdowns();
    });
}

function oaHistorySetFilter(key, value) {
    if (key === 'search') window.oaHistorySearch = String(value || '').trim().toLocaleLowerCase();
    if (key === 'period') window.oaHistoryPeriod = ['7','30','all'].includes(value) ? value : 'all';
    if (key === 'sort') window.oaHistorySort = ['recent','title'].includes(value) ? value : 'recent';
    renderOaHistoryDashboard();
}

function renderOaHistoryDashboard() {
    const rows = oaHistoryRows();
    const view = window.oaHistoryView || 'recent';
    const period = window.oaHistoryPeriod || 'all';
    const search = window.oaHistorySearch || '';
    const sort = window.oaHistorySort || 'recent';
    const playerList = document.getElementById('oa-player-history-list');
    const completedGrid = document.getElementById('history-grid');
    const playerSection = document.getElementById('oa-player-history');
    if (!playerList || !completedGrid || !playerSection) return;

    const filteredRows = rows.filter(row => (view !== 'watching' || !row.done) &&
        oaHistoryInPeriod(row.updated, period) &&
        String(row.title || '').toLocaleLowerCase().includes(search));
    if (sort === 'title') filteredRows.sort((a,b) => String(a.title).localeCompare(String(b.title),'ru'));
    else filteredRows.sort((a,b) => Number(b.updated || 0) - Number(a.updated || 0));

    playerList.replaceChildren();
    filteredRows.forEach(row => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'oa-history-progress-card';
        const title = document.createElement('strong');
        title.textContent = row.title;
        const info = document.createElement('span');
        info.textContent = `Серия ${row.ordinal} · ${row.done ? 'Просмотрена' : oaClock(Number(row.position) || 0)} · ${oaContinueDate(row.updated) || 'Дата неизвестна'}`;
        const duration = Number(row.duration), position = Number(row.position);
        const previousPercent = row.progress == null ? NaN : Number(row.progress);
        const percent = row.done ? 100 : (duration > 0 && Number.isFinite(position)
            ? Math.max(0,Math.min(100,position/duration*100)) : previousPercent);
        button.append(title, info);
        if (Number.isFinite(percent) && percent >= 0 && percent <= 100) {
            const progress = document.createElement('progress');
            progress.max = 100; progress.value = percent;
            progress.setAttribute('aria-label', `Просмотрено ${Math.round(percent)}%`);
            button.append(progress);
        }
        button.addEventListener('click', () => resumeOaHistory(row, button, 'history'));
        playerList.append(button);
    });
    if (!filteredRows.length) {
        const empty = document.createElement('p');
        empty.className = 'oa-history-inline-empty';
        empty.textContent = search ? 'По этому запросу ничего не найдено.' : (view === 'watching' ? 'Нет незавершённых просмотров.' : 'Пока нет записей о просмотре серий.');
        playerList.append(empty);
    }

    const completedCards = [...completedGrid.querySelectorAll('.catalog-card')];
    completedCards.forEach(card => {
        const title = String(card.querySelector('.catalog-card-title')?.textContent || '').toLocaleLowerCase();
        const stamp = Number(card.dataset.historyCreatedAt || 0);
        const matches = title.includes(search) && oaHistoryInPeriod(stamp, period);
        card.hidden = view === 'watching' || matches === false;
    });
    const showPlayer = view !== 'completed';
    const showCompleted = view !== 'watching';
    playerSection.hidden = !showPlayer;
    completedGrid.closest('[data-history-completed-section]')?.toggleAttribute('hidden', !showCompleted);
    document.querySelectorAll('#screen-history [data-history-view]').forEach(button => {
        const active = button.dataset.historyView === view;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
    });

    const completedCount = completedCards.length;
    const animeIds = new Set([...rows.map(row => String(row.animeId)), ...completedCards.map(card => String(card.dataset.animeId || ''))].filter(Boolean));
    const watchedHours = rows.reduce((sum,row) => sum + Math.max(0,Number(row.position)||0),0) / 3600;
    const activeDays = new Set(rows.filter(row => Number(row.updated)>0 && Date.now()-Number(row.updated)<30*86400000)
        .map(row => new Date(Number(row.updated)).toLocaleDateString('en-CA'))).size;
    const set = (id,value) => { const el=document.getElementById(id); if(el) el.textContent=String(value); };
    set('oa-history-stat-anime', animeIds.size);
    set('oa-history-stat-episodes', rows.length);
    set('oa-history-stat-hours', watchedHours < 1 ? Math.round(watchedHours*60)+' мин' : watchedHours.toFixed(1)+' ч');
    set('oa-history-stat-days', activeDays);
    set('oa-history-completed-count', completedCount);

    const activity = document.getElementById('oa-history-activity');
    if (activity) {
        activity.replaceChildren();
        const dayLabels = ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
        for (let offset=6; offset>=0; offset--) {
            const date = new Date(); date.setHours(0,0,0,0); date.setDate(date.getDate()-offset);
            const next = date.getTime()+86400000;
            const count = rows.filter(row => Number(row.updated)>=date.getTime() && Number(row.updated)<next).length;
            const cell = document.createElement('div');
            cell.className = 'oa-history-day' + (count ? ' has-activity' : '');
            cell.title = `${date.toLocaleDateString('ru-RU',{day:'numeric',month:'long'})}: ${count} ${count===1?'серия':count>1&&count<5?'серии':'серий'}`;
            const bar = document.createElement('i'); bar.style.setProperty('--activity-level',String(Math.min(1,count/4)));
            const label = document.createElement('span'); label.textContent = dayLabels[date.getDay()];
            cell.append(bar,label); activity.append(cell);
        }
    }
}

function renderOaPlayerHistory() {
    document.getElementById('oa-history-back').textContent = oaHistoryFromHome ? '← На главную' : '← В профиль';
    const rows = oaHistoryRows();
    oaDebug('player_history_render',{rows:rows.length,signedIn:Boolean(MY_ID)});
    renderOaHistoryDashboard();
}

function oaContinueDate(updated) {
    const stamp = Number(updated);
    if (!Number.isFinite(stamp) || stamp <= 0) return '';
    const date = new Date(stamp);
    if (isNaN(date.getTime())) return '';
    const minutes = Math.max(0, Math.floor((Date.now() - stamp) / 60000));
    if (!minutes) return 'Только что';
    const ago = (count, forms) => {
        const mod = count % 100;
        const n = count % 10;
        return count + ' ' + forms[mod > 10 && mod < 20 ? 2 : n === 1 ? 0 : n >= 2 && n <= 4 ? 1 : 2] + ' назад';
    };
    if (minutes < 60) return ago(minutes, ['минуту','минуты','минут']);
    if (minutes < 1440) return ago(Math.floor(minutes / 60), ['час','часа','часов']);
    const days = Math.floor(minutes / 1440);
    return days < 30 ? ago(days, ['день','дня','дней']) :
        [date.getDate(), date.getMonth() + 1, date.getFullYear()].map(n => String(n).padStart(2, '0')).join('.');
}

function oaRenderContinueHome() {
    const section = document.getElementById('section-continue');
    const list = document.getElementById('continue-list');
    if (!section || !list) return;
    section.hidden = !MY_ID;
    if (!MY_ID) { list.replaceChildren(); return; }
    try {
        const seen = new Set();
        const rows = Object.values(oaProgress()).filter(row => row && typeof row.title === 'string' && row.title &&
            !row.done && ['number','string'].includes(typeof row.releaseKey) && ['number','string'].includes(typeof row.ordinal))
            .sort((a,b) => (Number(b.updated) || 0) - (Number(a.updated) || 0)).filter(row => {
                const key = String(row.animeId ?? row.releaseKey);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            }).slice(0, 8);
        oaDebug('continue_render',{rows:rows.length,localProgressCount:Object.keys(oaProgress()).length,signedIn:Boolean(MY_ID)});
        section.hidden = rows.length === 0;
        list.hidden = !rows.length;
        list.replaceChildren(...rows.map(row => {
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'oa-continue-card';
            const time = oaClock(Number(row.position));
            const date = oaContinueDate(row.updated);
            const progress = Number(row.duration) > 0 ? Number(row.position) / Number(row.duration) * 100 : Number(row.progress);
            const percent = Math.max(0, Math.min(100, Number.isFinite(progress) ? progress : 0));
            card.innerHTML = `<span class="oa-continue-image" aria-hidden="true"><img alt="" hidden decoding="async">
                <span class="oa-continue-badge oa-continue-episode">Серия ${escapeHTML(row.ordinal)}</span>
                <span class="oa-continue-badge oa-continue-time">${time}</span>
                <span class="oa-continue-play"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5 20 12 8 19z"/></svg></span>
                <span class="oa-continue-progress"><i style="width:${percent}%"></i></span>
                </span><span class="oa-continue-info"><strong>${escapeHTML(row.title)}</strong>${date ? `<span class="oa-continue-updated">${date}</span>` : ''}</span>`;
            card.setAttribute('aria-label', `Продолжить: ${row.title}, серия ${row.ordinal}, ${time}`);
            const image = card.querySelector('img');
            const episodeImage = safeUrl(row.episodeImage);
            const poster = safeUrl(row.poster);
            const id = getAnimeShikimoriId({shikimoriId:row.shikimoriId, id:row.animeId});
            image.onload = () => { image.hidden = false; };
            const fallback = () => {
                // Display the saved poster immediately rather than waiting on a screenshot request.
                if (poster && poster !== episodeImage) {
                    image.onerror = loadFrame;
                    image.src = poster;
                } else loadFrame();
            };
            function loadFrame() {
                oaFirstContinueFrame(id).then(urls => {
                    if (!card.isConnected) return;
                    const candidates = urls.filter(url => url !== poster && url !== episodeImage);
                    const next = () => {
                        const src = candidates.shift();
                        if (src) image.src = src;
                        else { image.hidden = true; image.onerror = null; image.removeAttribute('src'); }
                    };
                    image.onerror = next;
                    next();
                }).catch(error => console.warn('Превью недоступно', error));
            }
            if (episodeImage) { image.onerror = fallback; image.src = episodeImage; }
            else fallback();
            card.addEventListener('click', () => resumeOaHistory(row, card, 'home'));
            return card;
        }));
        initDesktopCarouselControls();
    } catch (error) {
        oaDebug('continue_render_failed',{name:error?.name,message:error?.message});
        list.hidden = true;
        section.hidden = true;
        console.warn('Не удалось показать продолжение просмотра', error);
    }
}

const OA_PLAYER_PREFS = 'onika.player.preferences.v1';
const OA_PLAYER_PROGRESS = 'onika.player.progress.v1';
const OA_PLAYER_DEFAULTS = {volume:1, muted:false, rate:1, quality:'', next:true, opening:false, ending:false, previews:true, pauseInBackground:false, keepScreenOn:true};
const OA_SOURCE_BASE = new URL('./', document.currentScript?.src || location.href);

function oaRead(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; }
}
function oaWrite(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
}
function oaAccountStorageKey(key, account = MY_ID) { return `${key}:${account}`; }
function oaReadPersonal(key, fallback) { return MY_ID ? oaRead(oaAccountStorageKey(key), fallback) : fallback; }
function oaWritePersonal(key, value) { if (MY_ID) oaWrite(oaAccountStorageKey(key), value); }
function oaProgress() { return oaReadPersonal(OA_PLAYER_PROGRESS, {}); }
function oaSaved(key) { return oaProgress()[key]; }

// Player progress is persisted locally first and synchronized through the
// authenticated API. The server validates the Supabase access token and RLS
// remains responsible for row ownership.
const OA_PROGRESS_SYNC_BATCH_SIZE = 12;

const OA_PROGRESS_SYNC_DEBOUNCE_MS = 900;
const OA_PROGRESS_SYNC_POLL_MS = 5000;
const OA_PROGRESS_SYNC_MAX_RETRY_MS = 30000;
const oaProgressPendingByAccount = new Map();
let oaProgressSyncTimer = null;
let oaProgressPollTimer = null;
let oaProgressSyncPromise = null;
let oaProgressSyncAccount = null;
let oaProgressPullPromise = null;
let oaProgressPullAccount = null;
let oaProgressSyncRetryMs = 1000;
let oaProgressSyncKeepalive = false;
let oaProgressServerToLocalOffset = 0;
let oaProgressServerOffsetAccount = null;

function oaProgressSyncKey(row) {
    if (!row || typeof row !== 'object') return '';
    const animeId = String(row.animeId ?? '');
    const releaseKey = String(row.releaseKey ?? '');
    const ordinal = String(row.ordinal ?? '');
    if (!animeId || !releaseKey || !ordinal) return '';
    return JSON.stringify([animeId, releaseKey, ordinal]);
}

function oaProgressIsSyncable(row) {
    if (!row || typeof row !== 'object') return false;
    const animeId = String(row.animeId ?? '');
    const releaseKey = String(row.releaseKey ?? '');
    const ordinal = String(row.ordinal ?? '');
    return /^(?:shikimori_)?[1-9]\d{0,14}$/.test(animeId) &&
        /^[a-zA-Z0-9_.-]{1,180}$/.test(releaseKey) &&
        /^\d{1,6}(?:\.\d{1,6})?$/.test(ordinal) &&
        Number.isSafeInteger(row.updated) && row.updated > 0 &&
        Number.isFinite(row.position) && row.position >= 0 && row.position <= 86400 &&
        Number.isFinite(row.duration) && row.duration >= 0 && row.duration <= 86400 &&
        typeof row.done === 'boolean';
}

function oaPendingPlayerProgress(account) {
    let pending = oaProgressPendingByAccount.get(account);
    if (!pending) {
        const saved = oaRead(`onika.player.progress.pending.v1:${account}`, {});
        pending = new Map(Object.entries(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}));
        oaProgressPendingByAccount.set(account, pending);
    }
    return pending;
}
function oaPersistPendingPlayerProgress(account) {
    const pending = oaProgressPendingByAccount.get(account);
    if (!pending) return;
    oaWrite(`onika.player.progress.pending.v1:${account}`, Object.fromEntries(pending));
}

async function oaPlayerProgressAccessToken(account) {
    if (!supabaseClient || MY_ID !== account) { oaDebug('progress_token_skipped',{hasSupabase:Boolean(supabaseClient),accountCurrent:MY_ID===account}); return null; }
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) { oaDebug('progress_token_error',{name:error?.name,message:error?.message,code:error?.code}); throw error; }
    const session = data?.session;
    const valid=MY_ID===account && session?.user?.id===account && typeof session.access_token==='string';
    oaDebug('progress_token_result',{available:valid,sessionPresent:Boolean(session),accountMatches:session?.user?.id===account});
    if (!valid) return null;
    return session.access_token;
}

async function oaPlayerProgressRequest(path, token, body, keepalive = false) {
    oaDebug('progress_request_start',{route:path,itemCount:Array.isArray(body?.items)?body.items.length:0});
    const response = await oaApiFetch(BACKEND_URL + '/api/personal/' + path, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        keepalive
    });
    const data = await response.json().catch(() => null);
    oaDebug('progress_request_response',{route:path,status:response.status,itemCount:Array.isArray(data?.items)?data.items.length:null,error:data?.error});
    if (!response.ok) {
        const error = new Error('Player progress API HTTP ' + response.status);
        error.code = typeof data?.error === 'string' ? data.error : String(response.status);
        error.status = response.status;
        throw error;
    }
    if (!data || typeof data !== 'object') throw new Error('Invalid player progress response');
    return data;
}

function oaSchedulePlayerProgressSync(account, delay = OA_PROGRESS_SYNC_DEBOUNCE_MS, keepalive = false) {
    if (!account || MY_ID !== account) return;
    oaProgressSyncKeepalive = oaProgressSyncKeepalive || keepalive;
    clearTimeout(oaProgressSyncTimer);
    oaProgressSyncTimer = setTimeout(() => {
        oaProgressSyncTimer = null;
        void oaFlushPlayerProgressSync(account);
    }, delay);
}

function oaQueuePlayerProgressSync(account, row) {
    if (MY_ID !== account || !oaProgressIsSyncable(row)) return;
    const key = oaProgressSyncKey(row);
    if (!key) return;
    oaPendingPlayerProgress(account).set(key, { ...row });
    oaPersistPendingPlayerProgress(account);
    oaSchedulePlayerProgressSync(account);
}

async function oaFlushPlayerProgressSync(account = MY_ID) {
    if (!account || MY_ID !== account) return;
    const pending = oaPendingPlayerProgress(account);
    if (!pending.size) return;
    if (oaProgressSyncPromise) {
        await oaProgressSyncPromise.catch(() => {});
        if (MY_ID !== account) return;
        if (!pending.size) return;
    }

    const useKeepalive = oaProgressSyncKeepalive;
    oaProgressSyncKeepalive = false;
    const operation = (async () => {
        const token = await oaPlayerProgressAccessToken(account);
        if (MY_ID !== account) return;
        if (!token) throw new Error('Supabase session token unavailable');

        let firstBatch = true;
        while (MY_ID === account && pending.size) {
            const batch = [...pending.entries()].slice(0, OA_PROGRESS_SYNC_BATCH_SIZE);
            const result = await oaPlayerProgressRequest(
                'player-progress-save', token, {
                    items: batch.map(([, row]) => ({
                        ...row,
                        updated: Math.max(1, Math.round(Number(row.updated) - (
                            oaProgressServerOffsetAccount === account ? oaProgressServerToLocalOffset : 0
                        )))
                    }))
                },
                useKeepalive && firstBatch
            );
            firstBatch = false;
            if (MY_ID !== account) return;
            if (!Array.isArray(result.items) || result.items.length !== batch.length) {
                throw new Error('Incomplete player progress save response');
            }

            const savedByKey = new Map(result.items.map(row => [oaProgressSyncKey(row), row]));
            const responseServerTime = Number(result.serverTime);
            const responseOffset = Number.isSafeInteger(responseServerTime) && responseServerTime > 0
                ? Date.now() - responseServerTime
                : (oaProgressServerOffsetAccount === account ? oaProgressServerToLocalOffset : 0);
            if (Number.isSafeInteger(responseServerTime) && responseServerTime > 0) {
                oaProgressServerToLocalOffset = responseOffset;
                oaProgressServerOffsetAccount = account;
            }
            const local = oaProgress();
            let localChanged = false;
            for (const [key, sent] of batch) {
                const saved = savedByKey.get(key);
                if (!saved) throw new Error('Player progress save response missed an item');
                const queued = pending.get(key);
                const sameQueuedItem = queued && Number(queued.updated) === Number(sent.updated);
                if (!sameQueuedItem) continue;
                pending.delete(key);
                oaPersistPendingPlayerProgress(account);
                const current = local[key];
                if (current && Number(current.updated) === Number(sent.updated)) {
                    const savedServerStamp = Number(saved.updated);
                    const sentServerStamp = Math.round(Number(sent.updated) - (
                        oaProgressServerOffsetAccount === account ? oaProgressServerToLocalOffset : 0
                    ));
                    const serverHasNewerVersion = Number.isSafeInteger(savedServerStamp) &&
                        savedServerStamp > sentServerStamp;
                    local[key] = serverHasNewerVersion
                        ? {...saved, updated: savedServerStamp + responseOffset}
                        : {...saved, updated: Number(current.updated)};
                    localChanged = true;
                }
            }
            if (localChanged) {
                oaWritePersonal(OA_PLAYER_PROGRESS, local);
                try {
                    if (document.getElementById('screen-home')?.classList.contains('active')) oaRenderContinueHome();
                    if (document.getElementById('screen-history')?.classList.contains('active')) renderOaPlayerHistory();
                    if (document.getElementById('screen-episodes')?.classList.contains('active')) renderEpisodesSelection();
                } catch (error) { console.warn('Не удалось обновить сохранённый прогресс:', error); }
            }
            oaProgressSyncRetryMs = 1000;
            if (useKeepalive) break;
        }
    })();

    oaProgressSyncPromise = operation;
    oaProgressSyncAccount = account;
    let retryDelay = 0;
    try {
        await operation;
    } catch (error) {
        if (MY_ID === account) {
            console.warn('Синхронизация прогресса плеера недоступна:', error);
            retryDelay = oaProgressSyncRetryMs;
            oaProgressSyncRetryMs = Math.min(oaProgressSyncRetryMs * 2, OA_PROGRESS_SYNC_MAX_RETRY_MS);
        }
    } finally {
        if (oaProgressSyncPromise === operation) {
            oaProgressSyncPromise = null;
            oaProgressSyncAccount = null;
        }
        if (MY_ID === account && pending.size) {
            oaSchedulePlayerProgressSync(account, retryDelay || 100);
        }
    }
}

async function oaSyncPlayerProgress(account = MY_ID) {
    if (!account || MY_ID !== account) { oaDebug('progress_pull_skipped',{signedIn:Boolean(account),accountCurrent:MY_ID===account}); return; }
    oaDebug('progress_pull_start',{online:navigator.onLine});
    if (oaProgressPullPromise) {
        if (oaProgressPullAccount === account) return oaProgressPullPromise;
        await oaProgressPullPromise.catch(() => {});
        if (MY_ID !== account) return;
    }
    if (oaProgressSyncPromise) await oaProgressSyncPromise.catch(() => {});
    if (MY_ID !== account) return;

    const operation = (async () => {
        const token = await oaPlayerProgressAccessToken(account);
        if (!token || MY_ID !== account) { oaDebug('progress_pull_aborted',{tokenAvailable:Boolean(token),accountCurrent:MY_ID===account}); return; }
        const remote = await oaPlayerProgressRequest('player-progress', token, {});
        oaDebug('progress_pull_received',{remoteCount:Array.isArray(remote.items)?remote.items.length:null,localCount:Object.keys(oaProgress()).length,serverTimeValid:Number.isSafeInteger(Number(remote.serverTime))});
        if (MY_ID !== account) return;

        const serverTime = Number(remote.serverTime);
        const clientNow = Date.now();
        const hasServerClock = Number.isSafeInteger(serverTime) && serverTime > 0;
        const serverToLocalOffset = hasServerClock ? clientNow - serverTime : 0;
        if (hasServerClock) {
            oaProgressServerToLocalOffset = serverToLocalOffset;
            oaProgressServerOffsetAccount = account;
        }
        const merged = new Map();
        const remoteKeys = new Set();
        const remoteItems = Array.isArray(remote.items) ? remote.items.filter(oaProgressIsSyncable) : [];
        oaDebug('progress_pull_validated',{validCount:remoteItems.length,rejectedCount:(Array.isArray(remote.items)?remote.items.length:0)-remoteItems.length});
        for (const serverRow of remoteItems) {
            const key = oaProgressSyncKey(serverRow);
            if (!key) continue;
            const row = {...serverRow, updated: Number(serverRow.updated) + serverToLocalOffset};
            merged.set(key, { row, stamp: row.updated });
            remoteKeys.add(key);
        }

        const pending = oaPendingPlayerProgress(account);
        const localRowsToUpload = [];
        const localProgress = oaProgress();
        for (const [storageKey, row] of Object.entries(localProgress)) {
            const key = oaProgressSyncKey(row);
            if (!key) continue;
            const serverRow = merged.get(key);
            const queuedRow = pending.get(key);
            // The server is authoritative for already-synced rows. A local row
            // missing remotely is retained only when it is in the durable outbox
            // (for example, playback saved while offline).
            if (!serverRow) {
                if (queuedRow && oaProgressIsSyncable(queuedRow)) {
                    merged.set(key, { row: queuedRow, stamp: Number(queuedRow.updated) || 0 });
                    localRowsToUpload.push(queuedRow);
                }
                continue;
            }
            if (queuedRow && oaProgressIsSyncable(queuedRow) &&
                Number(queuedRow.updated) > serverRow.stamp) {
                merged.set(key, { row: queuedRow, stamp: Number(queuedRow.updated) });
                remoteKeys.delete(key);
                localRowsToUpload.push(queuedRow);
            } else {
                pending.delete(key);
            }
        }
        oaPersistPendingPlayerProgress(account);

        const selected = [...merged.entries()]
            .sort((a, b) => b[1].stamp - a[1].stamp)
            .slice(0, 600);
        const selectedKeys = new Set(selected.map(([key]) => key));
        oaWritePersonal(OA_PLAYER_PROGRESS, Object.fromEntries(selected.map(([key, value]) => [key, value.row])));
        oaDebug('progress_merge_saved',{mergedCount:selected.length,localRowsQueued:localRowsToUpload.length,remoteOnlyCount:remoteKeys.size});
        for (const row of localRowsToUpload) {
            if (selectedKeys.has(oaProgressSyncKey(row))) oaQueuePlayerProgressSync(account, row);
        }
        for (const [key, value] of selected) {
            if (remoteKeys.has(key)) oaActivePlayer?.applyRemoteProgress?.(value.row);
        }
        oaProgressSyncRetryMs = 1000;
        try {
            oaRenderContinueHome();
            if (document.getElementById('screen-history')?.classList.contains('active')) renderOaPlayerHistory();
            if (document.getElementById('screen-episodes')?.classList.contains('active')) renderEpisodesSelection();
        } catch (error) { console.warn('Не удалось обновить историю просмотра:', error); }
    })();

    oaProgressPullPromise = operation;
    oaProgressPullAccount = account;
    try {
        await operation;
    } catch (error) {
        oaDebug('progress_pull_failed',{name:error?.name,message:error?.message,status:error?.status,code:error?.code});
        if (MY_ID === account) {
            console.warn('Не удалось загрузить прогресс с сервера:', error);
        }
    } finally {
        if (oaProgressPullPromise === operation) {
            oaProgressPullPromise = null;
            oaProgressPullAccount = null;
        }
    }
}

function oaStartPlayerProgressSync(account) {
    clearInterval(oaProgressPollTimer);
    oaProgressPollTimer = null;
    clearTimeout(oaProgressSyncTimer);
    oaProgressSyncTimer = null;
    if (!account || MY_ID !== account) return;
    void oaSyncPlayerProgress(account);
    oaProgressPollTimer = setInterval(() => {
        if (MY_ID === account && !document.hidden) void oaSyncPlayerProgress(account);
    }, OA_PROGRESS_SYNC_POLL_MS);
}

window.addEventListener('online', () => {
    if (!MY_ID) return;
    void oaFlushPlayerProgressSync(MY_ID);
    void oaSyncPlayerProgress(MY_ID);
});
window.addEventListener('pageshow', () => {
    if (!MY_ID) return;
    void oaFlushPlayerProgressSync(MY_ID);
    void oaSyncPlayerProgress(MY_ID);
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden || !MY_ID) return;
    void oaFlushPlayerProgressSync(MY_ID);
    void oaSyncPlayerProgress(MY_ID);
});
function oaOrdinal(episode, index) { return episode?.ordinal ?? episode?.episode ?? episode?.number ?? index + 1; }
function oaEpisodeKey(anime, release, ordinal) { return JSON.stringify([String(anime?.id ?? ''), String(getAniLibertyReleaseKey(release) ?? ''), String(ordinal)]); }
function oaClock(seconds) {
    const total = Math.floor(Math.max(0, Number.isFinite(seconds) ? seconds : 0));
    const minutes = Math.floor(total / 60);
    const rest = String(total % 60).padStart(2,'0');
    return minutes < 60 ? `${String(minutes).padStart(2,'0')}:${rest}` : `${Math.floor(minutes/60)}:${String(minutes%60).padStart(2,'0')}:${rest}`;
}
function oaNumber(value) {
    if (value == null || value === '') return NaN;
    if (typeof value === 'string' && /^\d+(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(value)) return value.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
    return typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
}
function oaSegments(episode) {
    return ['opening','ending'].map(kind => {
        const source = episode?.[kind] ?? episode?.skips?.[kind] ?? episode?.timings?.[kind];
        const start = oaNumber(source?.start ?? source?.start_time ?? source?.[0] ?? episode?.[`${kind}_start`]);
        const end = oaNumber(source?.stop ?? source?.end ?? source?.end_time ?? source?.[1] ?? episode?.[`${kind}_end`]);
        return {kind, start, end, title:kind === 'opening' ? 'Пропустить опенинг' : 'Пропустить эндинг'};
    }).filter(({start,end}) => Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start);
}
function oaRecentEntries() {
    return Object.values(oaProgress()).filter(row => row?.releaseKey != null).sort((x,y) => y.updated - x.updated).slice(0,25);
}
function oaRenderRecent(list, select) {
    list.replaceChildren();
    const entries = oaRecentEntries();
    if (!entries.length) list.textContent = 'Здесь появятся серии, которые вы начали смотреть.';
    for (const row of entries) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = `${row.done ? '✓ ' : ''}${row.title} · серия ${row.ordinal} · ${oaClock(row.position)}`;
        button.onclick = () => select(row, button);
        list.append(button);
    }
}
function showOaRecentFromEpisodes(anchor) {
    if (!oaRequireAccount()) return;
    const existing = document.getElementById('oa-episodes-history');
    if (existing) { existing.remove(); return; }
    const list = document.createElement('div');
    list.id = 'oa-episodes-history'; list.className = 'oa-drawer oa-drawer-list';
    list.style.gridColumn = '1 / -1';
    anchor.after(list);
    oaRenderRecent(list, resumeOaHistory);
}
async function resumeOaHistory(row, button, backTab = 'episodes') {
    if (!oaRequireAccount()) return;
    const account = MY_ID;
    const request = ++oaRecentRequest;
    oaResumeRequestController?.abort();
    const visibleScreen = document.querySelector('.screen.active');
    const visit = oaHomeVisit;
    const stillHere = () => account === MY_ID && request === oaRecentRequest && visibleScreen?.classList.contains('active') && (backTab !== 'home' || visit === oaHomeVisit);
    const oldPlayer = oaActivePlayer;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const controller = new AbortController();
    oaResumeRequestController = controller;
    const timer = setTimeout(() => controller.abort(new DOMException('Calendar request timed out', 'TimeoutError')), 45000);
    try {
        const isAnimeVost = String(row.releaseKey).startsWith('animevost_');
        let release, episodes;
        if (isAnimeVost) {
            const id = String(row.releaseKey).slice('animevost_'.length);
            release = {id:Number(id), alias:'animevost_' + id, name:row.title, source:'animevost'};
            episodes = await loadAnimeVostEpisodes({id}, controller.signal);
        } else {
            const data = await aniLibertyRequest('/anime/releases/' + encodeURIComponent(String(row.releaseKey)), controller.signal);
            release = data?.data ?? data;
            episodes = getAniLibertyEpisodes(release);
        }
        if (!stillHere() || oldPlayer !== oaActivePlayer) return;
        // A server sync may have refreshed this episode while the release was loading.
        // Re-read the newest local row immediately before handing progress to the player.
        const progressKey = oaProgressSyncKey(row);
        const latestRow = progressKey ? oaProgress()[progressKey] : null;
        const resumeRow = latestRow && Number(latestRow.updated) > Number(row.updated) ? latestRow : row;
        const index = episodes.findIndex((episode,i) => String(oaOrdinal(episode,i)) === String(resumeRow.ordinal));
        if (index < 0) throw new Error('Серия отсутствует');
        const streams = getAniLibertyStreams(episodes[index]);
        if (!streams.length) throw new Error('Нет источника видео');
        currentAnimeForPlayer = {id:resumeRow.animeId, shikimoriId:resumeRow.shikimoriId, title_ru:resumeRow.title, poster:resumeRow.poster, kind:resumeRow.kind, status:resumeRow.status, episodes:resumeRow.total};
        currentAniLibertyRelease = release;
        currentAniLibertyEpisodes = episodes;
        oaCurrentReleaseLoader = isAnimeVost ? loadAnimeVostRelease : loadAniLibertyRelease;
        oaSelectedVoiceLabel = isAnimeVost ? 'AnimeVost' : 'AniLibria';
        const epsTitle = document.getElementById('eps-title');
        if (epsTitle) epsTitle.textContent = `${resumeRow.title} — серии`;
        openAniLibertyPlayer(streams, resumeRow.ordinal, episodes[index], backTab === 'home', {backTab, saved:resumeRow});
    } catch (_) {
        if (stillHere()) showToast('Не удалось открыть сохранённую серию. Попробуйте ещё раз.');
    } finally {
        clearTimeout(timer);
        if (oaResumeRequestController === controller) oaResumeRequestController = null;
        button.disabled = false;
        button.removeAttribute('aria-busy');
    }
}

function openAniLibertyPlayer(streams, ordinal, episode, autoplay = false, options = {}) {
    if (!oaAuthReady) {
        const requestId = ++oaPlayerOpenRequest;
        const queuedStreams = Array.isArray(streams) ? [...streams] : streams;
        void oaAuthReadyPromise.then(() => {
            if (requestId === oaPlayerOpenRequest) openAniLibertyPlayer(queuedStreams, ordinal, episode, autoplay, options);
        });
        return;
    }
    oaPlayerOpenRequest++;
    streams = (Array.isArray(streams) ? streams : [streams]).filter(stream => stream?.url);
    if (!streams.length) { showToast('Для серии не найдена ссылка на видео'); return; }
    const stage = document.getElementById('watch-player-container');
    if (!stage) return;
    const alreadyWatching = document.getElementById('screen-watch')?.classList.contains('active');
    oaWatchBackTab = options.backTab ?? (alreadyWatching ? oaWatchBackTab : 'episodes');
    disposeAniLibertyPlayer({keepFullscreen:true});
    ensureAniLibertyPlayerStyles();
    switchTab('watch');
    oaActivePlayer = mountOaPlayer(stage, streams, ordinal, episode, autoplay, options.saved);
}
function disposeAniLibertyPlayer(options) {
    const player = oaActivePlayer;
    oaActivePlayer = null;
    player?.destroy(options);
}
function closeAniLibertyPlayer() {
    switchTab(oaWatchBackTab);
}
function playEpisode(epNum) {
    const index = typeof epNum === 'object' ? currentAniLibertyEpisodes.indexOf(epNum) : Number(epNum) - 1;
    const episode = typeof epNum === 'object' ? epNum : currentAniLibertyEpisodes[index];
    if (!episode) { showToast('Серия не найдена'); return; }
    openAniLibertyPlayer(getAniLibertyStreams(episode), oaOrdinal(episode,index), episode);
}

function mountOaPlayer(stage, streams, ordinal, episode, autoplay, resumeRow) {
    const byId = id => document.getElementById(id);
    const screen = byId('screen-watch');
    const fullscreenTarget = screen || stage;
    const anime = currentAnimeForPlayer;
    const release = currentAniLibertyRelease;
    const title = playerText(anime?.title_ru || anime?.russian || anime?.title || anime?.name) || getAniLibertyReleaseTitle(release || {});
    const key = oaEpisodeKey(anime, release, ordinal);
    const playbackAccount = MY_ID;
    const saved = playbackAccount ? (resumeRow ?? oaSaved(key)) : undefined;
    const prefs = {...OA_PLAYER_DEFAULTS, ...oaReadPersonal(OA_PLAYER_PREFS,{})};
    const segments = oaSegments(episode);
    const episodeList = currentAniLibertyEpisodes.map((item,index) => ({item, ordinal:oaOrdinal(item,index), streams:getAniLibertyStreams(item)}));
    const currentIndex = episodeList.findIndex(entry => String(entry.ordinal) === String(ordinal));
    const controller = new AbortController();
    const on = (node,event,fn,options = {}) => node.addEventListener(event,fn,{...options,signal:controller.signal});
    stage.replaceChildren(byId('oa-player-template').content.cloneNode(true));
    screen.scrollTop = 0;
    const find = selector => stage.querySelector(selector);
    const control = name => find(`[data-control="${name}"]`);
    const video = find('video');
    const seekBar = find('.oa-seek');
    const skip = find('.oa-skip');
    const menu = find('.oa-settings');
    const qualityPanel = find('.oa-quality-panel');
    const subtitlePanel = find('.oa-subtitle-panel');
    const subtitleList = find('#watch-subtitles');
    const rotated = matchMedia('(orientation:portrait) and (max-width:900px)');
    const axisPoint = (event, node) => {
        const rect = node.getBoundingClientRect();
        return rotated.matches
            ? {x:event.clientY-rect.top, y:rect.right-event.clientX, width:rect.height}
            : {x:event.clientX-rect.left, y:event.clientY-rect.top, width:rect.width};
    };
    const status = byId('watch-status');
    const quality = byId('watch-quality');
    const drawer = byId('watch-drawer');
    const endCard = find('.oa-end-card');
    const endMessage = find('.oa-end-message');
    const nextEpisodeButton = find('[data-control="next-episode"]');
    const chooseEpisodesButton = find('[data-control="choose-episodes"]');
    const replayEpisodeButton = find('[data-control="replay-episode"]');
    const episodeButton = byId('watch-episodes');
    byId('watch-title').textContent = title;
    const voiceBadge = find('.oa-voice');
    const activeVoiceLabel = release?.source === 'animevost' || String(release?.alias || '').startsWith('animevost_')
        ? 'AnimeVost'
        : (selectedVoice === 'AnimeVost' ? 'AnimeVost' : 'AniLiberty');
    if (voiceBadge) voiceBadge.textContent = activeVoiceLabel;
    byId('watch-episode-label').textContent = `${ordinal} серия`;
    find('.oa-episode-badge').textContent = ordinal;
    const poster = episode?.preview?.src ?? (typeof episode?.preview === 'string' ? episode.preview : '') ?? '';
    if (poster) { try { const url = new URL(poster, ANILIBERTY_API_BASE + '/'); if (/^https?:$/.test(url.protocol)) video.poster = url.href; } catch (_) {} }
    let hls, sourceController, sourceIndex = -1, activeQuality = '', streamEpoch = 0, sourceHlsFailed = false;
    let disposed = false, loaded = false, seekingBar = false, wantedPosition = saved?.done ? 0 : Math.max(0, Number(saved?.position) || 0);
    let latestProgressStamp = Number(saved?.updated) || 0;
    let sessionStarted = false, done = Boolean(saved?.done), lastSaved = 0;
    let completionHandled = false, endTransitionTimer = null, progressSaveTimer = null;
    const xpAccount = playbackAccount, xpAnime = getAnimeShikimoriId(anime), xpEpisode = Number(ordinal);
    let xpPrev = null, xpIntervals = [], xpSkips = [], xpMs = 0, viewedIntervals = [];
    let idleTimer, feedbackTimer, wake, wakePending = false, gesture, tap, activeSegment, openDrawer = '';
    const skipped = new Set();
    let advertisedMedia = false;
    const playbackError = find('.oa-playback-error');
    const playbackErrorMessage = find('.oa-playback-error-message');
    const retryPlaybackButton = find('[data-control="retry-playback"]');
    const alternatePlaybackButton = find('[data-control="alternate-playback"]');
    const setStatus = text => {
        if (status.textContent !== text) status.textContent = text;
        status.classList.toggle('oa-status-loading', /^(Загружаю видео|Буферизация)/i.test(String(text || '')));
    };
    function clearPlaybackError() {
        playbackError.hidden = true;
        playbackErrorMessage.textContent = '';
    }
    function showPlaybackError(message) {
        playbackErrorMessage.textContent = message;
        const hasAlternate = streams.some((stream,index) => index !== sourceIndex && canPlayStream(stream));
        alternatePlaybackButton.hidden = !hasAlternate;
        playbackError.hidden = false;
        stage.classList.remove('oa-idle');
        clearTimeout(idleTimer);
    }
    const persist = () => { if (playbackAccount && MY_ID === playbackAccount) oaWritePersonal(OA_PLAYER_PREFS,prefs); };
    const duration = () => Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const clamp = (value,min,max) => Math.min(max,Math.max(min,value));
    const position = () => loaded ? video.currentTime : wantedPosition;
    const isHls = stream => stream.hls || /\.m3u8(?:[?#]|$)/i.test(stream.url);
    const canHls = () => Boolean(window.Hls?.isSupported());
    const nativeHls = () => Boolean(video.canPlayType('application/vnd.apple.mpegurl'));
    video.volume = clamp(Number(prefs.volume) || 0,0,1);
    video.muted = Boolean(prefs.muted);
    const initialRate = [0.5,0.75,1,1.25,1.5,1.75,2].includes(Number(prefs.rate)) ? Number(prefs.rate) : 1;
    video.defaultPlaybackRate = video.playbackRate = initialRate;
    const rateGroup = menu.querySelector('.oa-rates');
    if (!rateGroup.querySelector(`[data-rate="${initialRate}"]`)) {
        const legacyRate = document.createElement('button');
        legacyRate.type = 'button';
        legacyRate.dataset.rate = initialRate;
        legacyRate.textContent = `${initialRate}×`;
        const nextRate = [...rateGroup.children].find(button => Number(button.dataset.rate) > initialRate);
        rateGroup.insertBefore(legacyRate,nextRate || null);
    }
    function renderRate() {
        for (const button of rateGroup.children) {
            button.setAttribute('aria-pressed',String(Number(button.dataset.rate) === video.playbackRate));
        }
    }
    renderRate();

    function writeProgress() {
        if (!sessionStarted || !playbackAccount || MY_ID !== playbackAccount) {
            return;
        }
        try {
            const progress = oaProgress();
            const updated = Date.now();
            const total = duration() || Number(saved?.duration) || 0;
            const measuredPosition = position() || 0;
            const currentPosition = done && total > 0 ? total : Math.max(0, measuredPosition);
            const nextRow = {position:currentPosition, duration:total, done, updated, ordinal, title, animeId:anime?.id, shikimoriId:getAnimeShikimoriId(anime), poster:anime?.poster || anime?.image || anime?.cover || anime?.poster_url || '', episodeImage:video.poster || saved?.episodeImage || '', releaseKey:getAniLibertyReleaseKey(release) ?? saved?.releaseKey};
            progress[key] = nextRow;
            latestProgressStamp = updated;
            const rows = Object.entries(progress).sort((x,y) => y[1].updated - x[1].updated);
            oaWritePersonal(OA_PLAYER_PROGRESS,Object.fromEntries(rows.slice(0,600)));
            oaQueuePlayerProgressSync(playbackAccount, progress[key]);
            lastSaved = Date.now();
            flushPlaybackXP(false);
        } catch (error) {
            console.warn('Не удалось сформировать локальный прогресс воспроизведения:', error);
            throw error;
        }
        if (video.paused || done) {
            try {
                if (document.getElementById('screen-home')?.classList.contains('active')) oaRenderContinueHome();
                if (document.getElementById('screen-history')?.classList.contains('active')) renderOaPlayerHistory();
            } catch (error) { console.warn('Не удалось обновить историю просмотра:', error); }
        }
    }
    function recordPlaybackXP() {
        if (!xpAccount || xpAccount !== MY_ID) return;
        const time = video.currentTime, now = performance.now();
        const visible = !document.hidden || document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture';
        const previous = xpPrev;
        xpPrev = visible && !video.paused && !video.seeking && video.readyState >= 2 ? {time,now} : null;
        if (!previous || !xpPrev || !duration()) return;
        const delta = time - previous.time, wall = now - previous.now;
        if (delta <= 0 || wall <= 0 || wall > 4500 || delta > wall * video.playbackRate / 1000 + .18) return;
        const a = Math.round(previous.time * 10), b = Math.round(time * 10);
        if (b <= a) return;
        const last = xpIntervals.at(-1);
        if (last && last[1] === a && b-last[0] <= 1300) last[1] = b;
        else xpIntervals.push([a,b]);
        viewedIntervals.push([a,b]);
        xpMs += wall;
        flushPlaybackXP(false);
    }
    function markXPSkip(segment) {
        if (!xpAccount || xpAccount !== MY_ID) return;
        xpPrev = null;
        if (segment.end <= duration() && !xpSkips.some(x => x[0] === Math.round(segment.start*10)))
            xpSkips.push([Math.round(segment.start*10),Math.round(segment.end*10)]);
    }
    function flushPlaybackXP(force) {
        if (!xpAccount || MY_ID !== xpAccount || !xpAnime || !Number.isInteger(xpEpisode) || xpEpisode < 1 || !duration() || !xpIntervals.length) return;
        if (!force && xpMs < 12000 && xpIntervals.length < 40) return;
        const payload = {p_anime:Number(xpAnime),p_ep:xpEpisode,p_duration:Math.round(duration()*10),
            p_spans:xpIntervals,p_skips:xpSkips,p_ms:Math.round(xpMs)};
        xpIntervals = []; xpMs = 0;
        oaQueueXP(xpAccount,payload);
    }
    function findPlayableEpisodeIndex(direction = 1) {
        let start = currentIndex;
        if (start < 0 && direction > 0) {
            const currentNumber = Number(ordinal);
            if (Number.isFinite(currentNumber)) {
                return episodeList.findIndex(entry => Number(entry.ordinal) > currentNumber && entry.streams.length > 0);
            }
        }
        if (start < 0) return -1;
        for (let index = start + direction; index >= 0 && index < episodeList.length; index += direction) {
            if (episodeList[index].streams.length) return index;
        }
        return -1;
    }
    function goEpisode(direction, play = true) {
        const index = findPlayableEpisodeIndex(direction);
        if (index < 0) return false;
        const next = episodeList[index];
        openAniLibertyPlayer(next.streams,next.ordinal,next.item,play);
        return true;
    }
    function watchedCoverage() {
        const total = duration();
        if (!total || !viewedIntervals.length) return 0;
        const sorted = viewedIntervals.slice().sort((left,right) => left[0] - right[0]);
        let covered = 0, start = sorted[0][0], end = sorted[0][1];
        for (let index = 1; index < sorted.length; index++) {
            const span = sorted[index];
            if (span[0] <= end) end = Math.max(end, span[1]);
            else { covered += end - start; start = span[0]; end = span[1]; }
        }
        covered += end - start;
        return Math.max(0, Math.min(1, covered / (total * 10)));
    }
    function showEpisodeEndCard(completed) {
        const hasNext = findPlayableEpisodeIndex(1) >= 0;
        endMessage.textContent = completed
            ? 'Просмотр серии сохранён в истории.'
            : 'Серия завершилась, но просмотрено меньше 80%. Прогресс сохранён без отметки «Просмотрено».';
        nextEpisodeButton.hidden = !hasNext;
        nextEpisodeButton.textContent = prefs.next && hasNext
            ? 'Следующая серия · автопереход через 5 сек.'
            : 'Следующая серия';
        endCard.hidden = false;
        stage.classList.remove('oa-idle');
        clearTimeout(idleTimer);
        reveal();
        if (prefs.next && hasNext) {
            endTransitionTimer = setTimeout(() => {
                if (disposed || endCard.hidden) return;
                endCard.hidden = true;
                if (!goEpisode(1, true)) showEpisodeEndCard(completed);
            }, 5000);
        }
    }
    async function finishEpisode(nativeEnded = false) {
        if (completionHandled || disposed) return;
        completionHandled = true;
        flushPlaybackXP(true);
        if (watchedCoverage() >= 0.8) done = true;
        if (!video.paused) video.pause();
        writeProgress();
        renderDrawer();
        try { await oaFlushPlayerProgressSync(playbackAccount); }
        catch (error) { console.warn('Не удалось сохранить завершение серии:', error); }
        if (!disposed) showEpisodeEndCard(done);
    }
    function renderDrawer() {
        episodeButton.setAttribute('aria-expanded',String(openDrawer === 'episodes'));
        drawer.hidden = !openDrawer;
        drawer.replaceChildren();
        if (!openDrawer) return;
        const heading = document.createElement('h2');
        heading.textContent = `Серии · ${episodeList.length}`;
        const list = document.createElement('div');
        list.className = 'oa-drawer-list';
        drawer.append(heading,list);
        const progress = oaProgress();
        for (const item of episodeList) {
            const button = document.createElement('button');
            button.type = 'button';
            button.disabled = !item.streams.length;
            const completed = Boolean(progress[oaEpisodeKey(anime,release,item.ordinal)]?.done);
            button.textContent = `${completed ? '✓ ' : ''}${item.ordinal}`;
            button.classList.toggle('oa-episode-done',completed);
            if (String(item.ordinal) === String(ordinal)) button.setAttribute('aria-current','true');
            button.onclick = () => { if (String(item.ordinal) !== String(ordinal)) openAniLibertyPlayer(item.streams,item.ordinal,item.item,!video.paused); };
            list.append(button);
        }
    }
    function setDrawer(view) {
        openDrawer = view;
        renderDrawer();
    }
    function selectDrawer(view) {
        const nextView = openDrawer === view ? '' : view;
        toggleMenu(false);
        toggleQuality(false);
        toggleSubtitles(false);
        setDrawer(nextView);
        reveal();
    }
    on(episodeButton,'click',() => selectDrawer('episodes'));
    renderDrawer();

    function play() {
        video.play().catch(error => {
            if (disposed || error?.name === 'AbortError') return;
            if (error?.name === 'NotAllowedError') setStatus('Нажмите ▶, чтобы начать просмотр.');
            else {
                const message = 'Не удалось запустить видео. Проверьте источник и попробуйте ещё раз.';
                setStatus(message);
                showPlaybackError(message);
            }
        });
    }
    function toggle() { if (video.paused) play(); else video.pause(); }
    function seek(time) {
        if (!Number.isFinite(time) || !duration()) return;
        xpPrev = null;
        try { video.currentTime = clamp(time,0,duration()); } catch (_) {}
        updateProgress();
    }
    function announce(text) {
        const feedback = find('.oa-feedback');
        feedback.textContent = text;
        clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(() => { feedback.textContent = ''; },725);
    }
    function reveal() {
        stage.classList.remove('oa-idle');
        clearTimeout(idleTimer);
        if (!video.paused && menu.hidden && qualityPanel.hidden && subtitlePanel.hidden && !openDrawer && !status.textContent) idleTimer = setTimeout(() => {
            if (!seekingBar && !gesture) { closePreview(); stage.classList.add('oa-idle'); }
        },2600);
    }
    function refreshButtons() {
        stage.classList.toggle('oa-playing',!video.paused);
        stage.classList.toggle('oa-muted',video.muted || video.volume === 0);
        for (const name of ['center','play']) control(name).setAttribute('aria-label',video.paused ? 'Воспроизвести' : 'Пауза');
        control('mute').setAttribute('aria-label',video.muted ? 'Включить звук' : 'Выключить звук');
        reveal();
    }
    function updateProgress() {
        const total = duration(), time = video.currentTime;
        seekBar.disabled = !total;
        if (!seekingBar) seekBar.value = total ? Math.round(time * 1000/total) : 0;
        seekBar.style.setProperty('--progress',`${Number(seekBar.value)/10}%`);
        seekBar.setAttribute('aria-valuetext',oaClock(time));
        find('.oa-clock').textContent = `${oaClock(time)} / ${oaClock(total)}`;
        if (advertisedMedia && total) {
            try { navigator.mediaSession.setPositionState({duration:total, position:clamp(time,0,total), playbackRate:video.playbackRate}); } catch (_) {}
        }
        activeSegment = segments.find(segment => time >= segment.start && time < segment.end && segment.end <= total + 1);
        skip.hidden = !activeSegment;
        if (activeSegment) {
            skip.textContent = activeSegment.title;
            if (!video.paused && !video.seeking && prefs[activeSegment.kind] && !skipped.has(activeSegment.kind)) {
                skipped.add(activeSegment.kind);
                markXPSkip(activeSegment);
                seek(activeSegment.end);
            }
        }
    }
    function toggleMenu(force) {
        const open = force ?? menu.hidden;
        if (open) { toggleQuality(false); toggleSubtitles(false); setDrawer(''); }
        menu.hidden = !open;
        control('menu').setAttribute('aria-expanded',String(open));
        reveal();
    }
    function positionQualityPanel() {
        if (qualityPanel.hidden) return;
        const rect = control('quality').getBoundingClientRect();
        const anchor = axisPoint({clientX:(rect.left+rect.right)/2,clientY:(rect.top+rect.bottom)/2},stage);
        const buttonRight = anchor.x + control('quality').offsetWidth / 2;
        const right = clamp(anchor.width-buttonRight,12,Math.max(12,anchor.width-qualityPanel.offsetWidth-12));
        qualityPanel.style.setProperty('--quality-right',`${right}px`);
    }
    function toggleQuality(force) {
        const open = force ?? qualityPanel.hidden;
        if (open) { toggleMenu(false); toggleSubtitles(false); setDrawer(''); }
        qualityPanel.hidden = !open;
        control('quality').setAttribute('aria-expanded',String(open));
        positionQualityPanel();
        reveal();
    }
    function subtitleOptions() {
        const hlsTracks = hls?.subtitleTracks || [];
        if (hlsTracks.length) return hlsTracks.map((track,index) => ({
            type:'hls', index, label:track.name || track.lang || `Субтитры ${index+1}`
        }));
        return [...(video.textTracks || [])].map((track,index) => ({
            type:'native', index, label:track.label || track.language || `Субтитры ${index+1}`
        }));
    }
    function renderSubtitles() {
        const button = control('subtitles');
        const tracks = subtitleOptions();
        button.hidden = tracks.length === 0;
        if (!tracks.length) {
            subtitlePanel.hidden = true;
            button.setAttribute('aria-expanded','false');
            return;
        }
        const activeHls = hls?.subtitleTrack ?? -1;
        const nativeTracks = [...(video.textTracks || [])];
        const activeNative = nativeTracks.findIndex(track => track.mode === 'showing');
        const active = hls?.subtitleTracks?.length ? activeHls : activeNative;
        const options = [{type:'off',index:-1,label:'Выключены'},...tracks];
        subtitleList.replaceChildren(...options.map(option => {
            const item = document.createElement('button');
            item.type = 'button';
            item.textContent = option.label;
            item.dataset.subtitleType = option.type;
            item.dataset.subtitleIndex = String(option.index);
            item.setAttribute('aria-pressed',String(option.index === active && option.type !== 'off'));
            if (option.type === 'off') item.setAttribute('aria-pressed',String(active < 0));
            return item;
        }));
    }
    function toggleSubtitles(force) {
        const open = force ?? subtitlePanel.hidden;
        if (open) { toggleMenu(false); toggleQuality(false); setDrawer(''); }
        subtitlePanel.hidden = !open;
        control('subtitles').setAttribute('aria-expanded',String(open));
        reveal();
    }
    function chooseSubtitle(type,index) {
        if (type === 'hls' || hls?.subtitleTracks?.length) {
            if (hls) hls.subtitleTrack = type === 'off' ? -1 : index;
        } else {
            for (const [trackIndex,track] of [...(video.textTracks || [])].entries()) {
                track.mode = type !== 'off' && trackIndex === index ? 'showing' : 'disabled';
            }
        }
        renderSubtitles();
        toggleSubtitles(false);
        control('subtitles').focus({preventScroll:true});
        reveal();
    }

    on(window,'resize',positionQualityPanel);
    on(control('fullscreen'),'click',fullScreen);
    on(document,'fullscreenchange',() => {
        const active = document.fullscreenElement === fullscreenTarget || document.fullscreenElement === stage;
        control('fullscreen').setAttribute('aria-label',active || fullscreenTarget.classList.contains('oa-landscape-fallback') ? 'Выйти из полноэкранного режима' : 'На весь экран');
        if (active && window.innerHeight > window.innerWidth) fullscreenTarget.classList.add('oa-landscape-fallback');
        if (!active) {
            fullscreenTarget.classList.remove('oa-landscape-fallback');
            stage.classList.remove('oa-landscape-fallback');
            try { window.screen.orientation?.unlock?.(); } catch (_) {}
        }
        reveal();
    });
    on(window,'orientationchange',() => {
        if (window.innerWidth > window.innerHeight) {
            fullscreenTarget.classList.remove('oa-landscape-fallback');
            stage.classList.remove('oa-landscape-fallback');
        } else if (document.fullscreenElement === fullscreenTarget) {
            fullscreenTarget.classList.add('oa-landscape-fallback');
        }
    });
    on(control('subtitles'),'click',() => toggleSubtitles());
    on(subtitleList,'click',event => {
        const option = event.target.closest('button[data-subtitle-type]');
        if (option) chooseSubtitle(option.dataset.subtitleType,Number(option.dataset.subtitleIndex));
    });
    on(video.textTracks,'addtrack',renderSubtitles);
    on(video.textTracks,'removetrack',renderSubtitles);
    on(video.textTracks,'change',renderSubtitles);
    async function fullScreen() {
        const nativeFullscreen = document.fullscreenElement === fullscreenTarget || document.fullscreenElement === stage;
        const fallbackFullscreen = fullscreenTarget.classList.contains('oa-landscape-fallback');
        if (nativeFullscreen) {
            await document.exitFullscreen().catch(() => {});
            return;
        }
        if (fallbackFullscreen) {
            fullscreenTarget.classList.remove('oa-landscape-fallback');
            return;
        }
        fullscreenTarget.classList.add('oa-landscape-fallback');
        if (fullscreenTarget.requestFullscreen) {
            try {
                await fullscreenTarget.requestFullscreen();
                try {
                    if (window.screen.orientation?.lock) await window.screen.orientation.lock('landscape');
                } catch (_) {}
                if (window.innerWidth > window.innerHeight) {
                    fullscreenTarget.classList.remove('oa-landscape-fallback');
                } else {
                    fullscreenTarget.classList.add('oa-landscape-fallback');
                }
                return;
            } catch (_) {
                /* Keep the CSS fallback: some Android WebViews reject Fullscreen API. */
            }
        }
        announce('Включён горизонтальный режим плеера');
    }
    let pipTransition = false;
    function syncPictureInPicture() {
        const active = document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture';
        control('pip').setAttribute('aria-pressed',String(active));
        control('pip').setAttribute('aria-label',active ? 'Выйти из режима картинки в картинке' : 'Картинка в картинке');
        stage.classList.toggle('oa-pip-active',active);
    }
    async function pictureInPicture() {
        if (pipTransition || disposed) return;
        pipTransition = true;
        control('pip').disabled = true;
        try {
            if (document.pictureInPictureElement === video) {
                await document.exitPictureInPicture();
            } else if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
                if (video.readyState < 1 || video.disablePictureInPicture) {
                    announce('Картинка в картинке сейчас недоступна');
                    return;
                }
                await video.requestPictureInPicture();
            } else if (video.webkitSupportsPresentationMode?.('picture-in-picture')) {
                const next = video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
                video.webkitSetPresentationMode(next);
            } else {
                announce('Браузер не поддерживает PiP');
                return;
            }
            toggleMenu(false);
            syncPictureInPicture();
        } catch (error) {
            console.warn('OnikaPlayer PiP:',error?.name || 'Error',error?.message || '');
            announce(error?.name === 'NotAllowedError'
                ? 'Браузер не разрешил включить PiP'
                : 'Не удалось переключить PiP');
        } finally {
            pipTransition = false;
            control('pip').disabled = false;
            syncPictureInPicture();
        }
    }
    control('pip').hidden = !(document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') && !video.webkitSetPresentationMode;
    for (const eventName of ['enterpictureinpicture','leavepictureinpicture']) {
        on(video,eventName,syncPictureInPicture);
    }
    on(document,'leavepictureinpicture',syncPictureInPicture);
    on(video,'webkitpresentationmodechanged',syncPictureInPicture);
    syncPictureInPicture();
    const mediaHandlers = { play, pause:() => video.pause(), seekbackward:event => seek(video.currentTime-(event.seekOffset || 10)), seekforward:event => seek(video.currentTime+(event.seekOffset || 10)), seekto:event => seek(event.seekTime), previoustrack:() => goEpisode(-1), nexttrack:() => goEpisode(1) };
    function mediaSession(state) {
        if (!navigator.mediaSession) return;
        if (!advertisedMedia && state === 'playing') {
            try { if (window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({title,artist:`Серия ${ordinal}`,album:'OnikaAnime'}); } catch (_) {}
            for (const [action,handler] of Object.entries(mediaHandlers)) try { navigator.mediaSession.setActionHandler(action,handler); } catch (_) {}
            advertisedMedia = true;
        }
        if (advertisedMedia) try { navigator.mediaSession.playbackState = state; } catch (_) {}
    }
    function releaseWake() {
        const lock = wake;
        wake = null;
        lock?.release().catch(() => {});
    }
    async function keepAwake() {
        if (!prefs.keepScreenOn || disposed || video.paused || document.hidden || wakePending || wake || !navigator.wakeLock) return;
        wakePending = true;
        try {
            const lock = await navigator.wakeLock.request('screen');
            if (!prefs.keepScreenOn || disposed || video.paused || document.hidden) { await lock.release(); return; }
            wake = lock;
            lock.addEventListener('release',() => { if (wake === lock) wake = null; },{once:true});
        } catch (_) {} finally { wakePending = false; }
    }

    const preview = find('.oa-preview');
    const canvas = preview.querySelector('canvas');
    const frames = new Map();
    let previewVideo, previewHls, previewWorker, previewTimer, previewInitTimer, previewReady = false, previewBlocked = false, previewBusy = false, previewTarget, previewDecodeTarget, previewFlight, previewWanted, previewGeneration = 0;
    function closePreview() { preview.hidden = true; previewWanted = null; clearTimeout(previewTimer); }
    function resetPreview() {
        closePreview();
        previewGeneration++;
        clearTimeout(previewInitTimer);
        previewWorker?.terminate(); previewWorker = null;
        previewHls?.destroy(); previewHls = null;
        if (previewVideo) { previewVideo.removeAttribute('src'); previewVideo.load(); previewVideo = null; }
        frames.clear(); previewReady = false; previewBlocked = false; previewBusy = false; previewFlight = null;
    }
    function showFrame(time, image) {
        if (time !== previewWanted || preview.hidden) return;
        try { canvas.getContext('2d').drawImage(image,0,0,160,90); canvas.hidden = false; } catch (_) {}
    }
    function finishPreview(time, image) {
        frames.set(time,image);
        if (frames.size > 18) frames.delete(frames.keys().next().value);
        showFrame(time,image);
    }
    async function capturePreview() {
        if (!previewBusy || !previewVideo || previewVideo.seeking || previewVideo.readyState < 2) return;
        const generation = previewGeneration, frameTime = previewDecodeTarget, source = previewVideo;
        previewBusy = false;
        if (previewFlight != null) return;
        if (window.createImageBitmap && window.Worker && window.OffscreenCanvas) {
            previewFlight = frameTime;
            try {
                if (!previewWorker) {
                    previewWorker = new Worker(new URL('player-preview-worker.js',OA_SOURCE_BASE));
                    previewWorker.onmessage = event => {
                        if (generation !== previewGeneration) return;
                        previewFlight = null;
                        if (!event.data.blob) {
                            if (previewWanted !== event.data.time) requestPreviewFrame();
                            return;
                        }
                        createImageBitmap(event.data.blob).then(bitmap => {
                            if (generation !== previewGeneration) { bitmap.close(); return; }
                            const image = document.createElement('canvas'); image.width = 160; image.height = 90;
                            image.getContext('2d').drawImage(bitmap,0,0); bitmap.close();
                            finishPreview(event.data.time,image);
                        }).catch(() => {});
                        if (previewWanted !== event.data.time) requestPreviewFrame();
                    };
                    previewWorker.onerror = () => { previewWorker?.terminate(); previewWorker = null; previewFlight = null; };
                }
                const bitmap = await createImageBitmap(source);
                if (generation !== previewGeneration) { bitmap.close(); return; }
                previewWorker.postMessage({bitmap,time:frameTime},[bitmap]);
                return;
            } catch (_) { previewFlight = null; }
        }
        if (generation !== previewGeneration) return;
        try {
            const image = document.createElement('canvas'); image.width = 160; image.height = 90;
            image.getContext('2d').drawImage(source,0,0,160,90);
            finishPreview(frameTime,image);
        } catch (_) { previewBlocked = true; }
        if (previewWanted !== frameTime) requestPreviewFrame();
    }
    function requestPreviewFrame() {
        if (previewWanted == null || previewBlocked || sourceIndex < 0 || frames.has(previewWanted) || previewFlight != null) return;
        previewTarget = previewWanted;
        if (!previewVideo) {
            const generation = previewGeneration;
            const source = streams[sourceIndex];
            previewVideo = document.createElement('video');
            previewVideo.crossOrigin = 'anonymous'; previewVideo.muted = true; previewVideo.playsInline = true; previewVideo.preload = 'auto';
            previewInitTimer = setTimeout(() => { if (!previewReady && generation === previewGeneration) { resetPreview(); previewBlocked = true; } },9000);
            const failure = () => { if (generation === previewGeneration) { resetPreview(); previewBlocked = true; } };
            previewVideo.addEventListener('loadedmetadata',() => {
                if (generation !== previewGeneration) return;
                clearTimeout(previewInitTimer); previewReady = true; requestPreviewFrame();
            },{once:true});
            const captureCurrent = () => { if (generation === previewGeneration) capturePreview(); };
            previewVideo.addEventListener('loadeddata',captureCurrent);
            previewVideo.addEventListener('seeked',captureCurrent);
            previewVideo.addEventListener('error',failure,{once:true});
            if (isHls(source) && canHls()) {
                const instance = previewHls = new window.Hls({autoStartLoad:false,maxBufferLength:4,backBufferLength:0,startLevel:0,enableWorker:true});
                if (window.Hls.Events.SUBTITLE_TRACKS_UPDATED) instance.on(window.Hls.Events.SUBTITLE_TRACKS_UPDATED,() => {
                if (hls === instance && epoch === streamEpoch && !disposed) renderSubtitles();
            });
            if (window.Hls.Events.SUBTITLE_TRACK_SWITCH) instance.on(window.Hls.Events.SUBTITLE_TRACK_SWITCH,() => {
                if (hls === instance && epoch === streamEpoch && !disposed) renderSubtitles();
            });
            instance.on(window.Hls.Events.MANIFEST_PARSED,() => {
                    if (generation !== previewGeneration) return;
                    if (instance.levels.length > 1) instance.loadLevel = 0;
                    instance.startLoad(previewTarget);
                });
                instance.on(window.Hls.Events.ERROR,(_event,data) => { if (data.fatal) failure(); });
                instance.attachMedia(previewVideo); instance.loadSource(source.url);
            } else previewVideo.src = source.url;
            return;
        }
        if (!previewReady || previewBusy || !Number.isFinite(previewVideo.duration)) return;
        previewDecodeTarget = previewTarget;
        previewBusy = true;
        try { previewVideo.currentTime = clamp(previewDecodeTarget,0,Math.max(0,previewVideo.duration-.15)); }
        catch (_) { previewBusy = false; return; }
        if (!previewVideo.seeking) capturePreview();
    }
    function previewAt(value, offset) {
        if (!duration() || !prefs.previews) return;
        preview.hidden = false;
        const width = canvas.offsetWidth || Math.min(160,stage.clientWidth*.30);
        preview.style.left = `${clamp(offset, width/2, Math.max(width/2,seekBar.clientWidth-width/2))}px`;
        preview.querySelector('span').textContent = oaClock(value);
        const frame = Math.max(0,Math.floor(value/4)*4);
        if (frame === previewWanted) return;
        canvas.hidden = true;
        previewWanted = frame;
        if (frames.has(frame)) { showFrame(frame,frames.get(frame)); return; }
        clearTimeout(previewTimer);
        previewTimer = setTimeout(requestPreviewFrame,200);
    }

    const streamKey = (stream,index) => stream.height ? `${stream.height}p` : `stream-${index}`;
    const masterIndex = () => streams.findIndex(stream => !stream.height && isHls(stream));
    const canPlayStream = stream => !isHls(stream) || canHls() || nativeHls();
    function streamOptions() {
        const options = [];
        const usedHeights = new Set();
        const master = masterIndex();
        if (master >= 0 && canPlayStream(streams[master])) {
            options.push({value:hls?.levels.length > 1 && sourceIndex === master ? 'auto' : `source:${master}`,label:'Авто',height:0});
        }
        for (const [index,stream] of streams.entries()) {
            if (index === master || !canPlayStream(stream) || usedHeights.has(stream.height)) continue;
            if (stream.height) usedHeights.add(stream.height);
            options.push({value:`source:${index}`,label:stream.height ? `${stream.height}p` : streams.length === 1 ? 'Исходное' : `Поток ${index+1}`,height:stream.height});
        }
        const adaptive = hls?.levels.length > 1;
        if (adaptive) {
            if (!options.some(option => option.label === 'Авто')) options.unshift({value:'auto',label:'Авто',height:0});
            hls.levels.forEach((level,index) => {
                if (!level.height || usedHeights.has(level.height)) return;
                usedHeights.add(level.height);
                options.push({value:`level:${index}`,label:`${level.height}p`,height:level.height});
            });
        }
        return options.sort((left,right) => left.height - right.height);
    }
    function currentQualityOption(options) {
        return options.find(option => option.value === activeQuality)
            || options.find(option => option.height === streams[sourceIndex]?.height && option.height > 0);
    }
    function updateQualityBadge(option, levelIndex = hls?.currentLevel) {
        const height = option?.height || (option?.label === 'Авто' ? hls?.levels[levelIndex]?.height : 0);
        find('.oa-quality-badge').textContent = height || (option?.label === 'Авто' ? 'Авто' : '');
        control('quality').setAttribute('aria-label',option ? `Качество видео, ${option.label}` : 'Качество видео');
    }
    function renderQuality() {
        const options = streamOptions();
        const selected = currentQualityOption(options);
        if (!options.length) {
            const empty = document.createElement('span');
            empty.textContent = 'Нет доступных потоков';
            quality.replaceChildren(empty);
        } else {
            const focused = quality.contains(document.activeElement) ? document.activeElement.dataset.quality : '';
            const buttons = options.map(option => {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.quality = option.value;
                button.textContent = option.label;
                button.setAttribute('aria-pressed',String(option === selected));
                return button;
            });
            quality.replaceChildren(...buttons);
            if (focused && !qualityPanel.hidden) {
                const focusTarget = buttons.find(button => button.dataset.quality === focused)
                    || buttons.find(button => button.getAttribute('aria-pressed') === 'true') || buttons[0];
                focusTarget.focus({preventScroll:true});
            }
        }
        updateQualityBadge(selected);
    }
    function loadSource(index, resume, startPlaying, preferred = '') {
        const source = streams[index];
        if (!source) return;
        const epoch = ++streamEpoch;
        sourceController?.abort();
        sourceController = new AbortController();
        const listen = (event,fn,options = {}) => video.addEventListener(event,fn,{...options,signal:sourceController.signal});
        loaded = false;
        sourceHlsFailed = false;
        wantedPosition = resume;
        video.pause();
        hls?.destroy(); hls = null;
        resetPreview();
        video.removeAttribute('src'); video.load();
        sourceIndex = index;
        activeQuality = `source:${index}`;
        subtitlePanel.hidden = true;
        control('subtitles').setAttribute('aria-expanded','false');
        control('subtitles').hidden = true;
        subtitleList.replaceChildren();
        clearPlaybackError();
        setStatus('Загружаю видео…');
        renderQuality();
        listen('loadedmetadata',() => {
            clearPlaybackError();
            loaded = true;
            if (duration() && wantedPosition > 0) seek(Math.min(wantedPosition,Math.max(0,duration()-.25)));
            updateProgress();
            if (startPlaying && video.paused) play();
            renderSubtitles();
        },{once:true});
        listen('canplay',() => { clearPlaybackError(); if (video.paused) setStatus('Видео загружено.'); },{once:true});
        listen('error',() => {
            if (sourceHlsFailed) return;
            const unsupported = isHls(source) && !nativeHls() && !canHls();
            const message = unsupported
                ? 'Этот браузер не поддерживает воспроизведение HLS.'
                : 'Не удалось загрузить видеопоток. Возможно, источник временно недоступен или соединение блокируется сетью.';
            setStatus(message);
            showPlaybackError(message);
        });
        if (isHls(source) && canHls()) {
            const instance = hls = new window.Hls({enableWorker:true});
            instance.on(window.Hls.Events.MANIFEST_PARSED,() => {
                if (epoch !== streamEpoch || disposed) return;
                if (instance.levels.length > 1) {
                    const match = instance.levels.findIndex(level => `${level.height}p` === preferred);
                    const standalone = streams.findIndex((item,i) => streamKey(item,i) === preferred);
                    if (match < 0 && standalone >= 0 && standalone !== index) {
                        loadSource(standalone,wantedPosition,startPlaying,preferred); return;
                    }
                    if (match >= 0 && standalone >= 0 && standalone !== index) {
                        loadSource(standalone,wantedPosition,startPlaying,preferred); return;
                    }
                    instance.currentLevel = match;
                    activeQuality = match < 0 ? 'auto' : `level:${match}`;
                }
                renderQuality();
            });
            instance.on(window.Hls.Events.LEVEL_SWITCHED,(_event,data) => {
                if (hls === instance && epoch === streamEpoch && !disposed) {
                    updateQualityBadge(currentQualityOption(streamOptions()),data.level);
                }
            });
            instance.on(window.Hls.Events.ERROR,(_event,data) => {
                if (!data.fatal || epoch !== streamEpoch || disposed) return;
                if (!loaded && nativeHls()) { hls.destroy(); hls = null; activeQuality = `source:${index}`; renderQuality(); video.src = source.url; return; }
                sourceHlsFailed = true;
                const responseCode = Number(data.response?.code || data.networkDetails?.status || 0);
                let message;
                if (responseCode === 401 || responseCode === 403) {
                    message = `Видеосервер отклонил доступ (HTTP ${responseCode}). Попробуйте другой источник.`;
                } else if (responseCode === 404) {
                    message = 'Видеопоток не найден (HTTP 404). Возможно, релиз больше недоступен.';
                } else if (responseCode === 503 || responseCode >= 500) {
                    message = `Видеосервер временно недоступен (HTTP ${responseCode}). Попробуйте позже или выберите другой источник.`;
                } else if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
                    message = 'Не удалось загрузить HLS-поток. Проверьте подключение к интернету или выберите другой источник.';
                } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
                    message = 'Ошибка обработки видеопотока. Попробуйте другое качество.';
                } else {
                    message = 'Ошибка HLS. Попробуйте другой вариант качества.';
                }
                setStatus(message);
                showPlaybackError(message);
            });
            instance.attachMedia(video); instance.loadSource(source.url);
        } else video.src = source.url;
    }
    on(control('quality'),'click',event => {
        toggleQuality();
        if (!qualityPanel.hidden && event.detail === 0) {
            (quality.querySelector('[aria-pressed=true]') || quality.querySelector('button'))?.focus();
        }
    });
    on(quality,'click',event => {
        const button = event.target.closest('button[data-quality]');
        if (!button) return;
        const selected = button.dataset.quality;
        toggleQuality(false);
        control('quality').focus({preventScroll:true});
        if (selected === 'auto' && hls) { hls.currentLevel = -1; activeQuality = selected; prefs.quality = 'auto'; }
        else if (selected.startsWith('level:') && hls) {
            const index = Number(selected.split(':')[1]);
            hls.currentLevel = index; activeQuality = selected; prefs.quality = `${hls.levels[index].height}p`;
        } else {
            const index = Number(selected.split(':')[1]);
            if (!streams[index] || !canPlayStream(streams[index])) return;
            prefs.quality = !streams[index].height && isHls(streams[index]) ? 'auto' : streamKey(streams[index],index);
            if (index !== sourceIndex) loadSource(index,position(),!video.paused,prefs.quality);
            else if (hls?.levels.length > 1) { hls.currentLevel = -1; activeQuality = 'auto'; renderQuality(); }
        }
        persist();
        renderQuality();
    });

    on(retryPlaybackButton,'click',() => {
        if (sourceIndex < 0 || !streams[sourceIndex]) return;
        loadSource(sourceIndex,position(),true,prefs.quality);
    });
    on(alternatePlaybackButton,'click',() => {
        const nextIndex = streams.findIndex((stream,index) => index !== sourceIndex && canPlayStream(stream));
        if (nextIndex < 0) return;
        loadSource(nextIndex,position(),true,prefs.quality);
    });
    on(control('play'),'click',toggle);
    on(control('center'),'click',toggle);
    on(nextEpisodeButton,'click',() => {
        clearTimeout(endTransitionTimer);
        endCard.hidden = true;
        if (!goEpisode(1, true)) { setDrawer('episodes'); episodeButton.focus({preventScroll:true}); }
    });
    on(chooseEpisodesButton,'click',() => {
        clearTimeout(endTransitionTimer);
        endCard.hidden = true;
        selectDrawer('episodes');
        episodeButton.focus({preventScroll:true});
    });
    on(replayEpisodeButton,'click',() => {
        clearTimeout(endTransitionTimer);
        endCard.hidden = true;
        completionHandled = false;
        seek(0);
        play();
    });
    on(control('back'),'click',closeAniLibertyPlayer);
    for (const [name,delta] of [['rewind',-10],['forward',10]]) {
        on(control(name),'click',() => {
            if (!duration()) return;
            seek(video.currentTime+delta);
            announce(delta < 0 ? '−10 сек.' : '+10 сек.');
        });
    }
    on(document,'fullscreenchange',positionQualityPanel);
    on(video,'loadeddata',() => stage.classList.add('oa-has-frame'));
    on(control('mute'),'click',() => {
        if (video.volume === 0) { changeVolume(.5); return; }
        video.muted = !video.muted;
    });
    on(control('pip'),'click',pictureInPicture);
    on(control('menu'),'click',event => {
        toggleMenu();
        if (!menu.hidden && event.detail === 0) rateGroup.querySelector('[aria-pressed=true]')?.focus();
    });
    on(rateGroup,'click',event => {
        const button = event.target.closest('button[data-rate]');
        if (!button) return;
        const rate = Number(button.dataset.rate);
        video.defaultPlaybackRate = video.playbackRate = rate;
        renderRate();
    });
    on(skip,'click',() => { if (activeSegment) { skipped.add(activeSegment.kind); markXPSkip(activeSegment); seek(activeSegment.end); } });
    for (const input of menu.querySelectorAll('[data-pref]')) {
        const name = input.dataset.pref;
        if (input.type === 'checkbox') input.checked = Boolean(prefs[name]); else input.value = prefs[name];
        on(input,'input',() => {
            if (name === 'volume') { changeVolume(Number(input.value)); return; }
            prefs[name] = input.checked;
            if (name === 'keepScreenOn') {
                if (input.checked) keepAwake();
                else releaseWake();
            }
            if (name === 'previews' && !input.checked) resetPreview();
            persist(); updateProgress();
        });
    }
    function changeVolume(value) {
        const next = clamp(value,0,1);
        video.volume = next;
        if (next > 0 && video.muted) video.muted = false;
        if (Math.abs(video.volume-next) > .02) {
            menu.querySelector('[data-pref="volume"]').value = video.volume;
            announce('Громкость регулируется кнопками телефона');
        } else announce(`${Math.round(next*100)}%`);
    }
    on(video,'volumechange',() => {
        prefs.volume = video.volume; prefs.muted = video.muted;
        menu.querySelector('[data-pref="volume"]').value = video.volume;
        persist(); refreshButtons();
    });
    on(video,'ratechange',() => {
        xpPrev = null;
        prefs.rate = video.playbackRate;
        renderRate();
        persist();
        updateProgress();
    });
    // Update controls as soon as playback is requested; `playing` remains the
    // authoritative event for starting progress persistence after media is ready.
    on(video,'play',refreshButtons);
    on(video,'playing',() => {
        if (!sessionStarted) {
            // Replaying a completed episode starts at zero; don't persist it as
            // completed until this playback reaches the end again.
            if (done && wantedPosition <= 0) done = false;
            sessionStarted = true;
            writeProgress();
            if (!progressSaveTimer) {
                progressSaveTimer = setInterval(() => {
                    if (sessionStarted && loaded && !video.paused && !video.seeking &&
                        Date.now() - lastSaved >= 3000) writeProgress();
                }, 3000);
            }
        }
        recordPlaybackXP();
        setStatus(''); mediaSession('playing'); keepAwake(); refreshButtons();
    });
    on(video,'waiting',() => { xpPrev = null; if (!video.paused) setStatus('Буферизация…'); });
    on(video,'pause',() => {
        xpPrev = null;
        flushPlaybackXP(true);
        writeProgress();
        void oaFlushPlayerProgressSync(playbackAccount);
        mediaSession('paused');
        releaseWake();
        refreshButtons();
    });
    on(video,'durationchange',updateProgress);
    on(video,'timeupdate',() => {
        recordPlaybackXP();
        updateProgress();
        if (sessionStarted && Date.now()-lastSaved>4000) writeProgress();
        // HLS streams and mobile browsers may omit the native ended event.
        // Show the end controls from playback position even when anti-seek coverage
        // is insufficient to award the completed flag.
        if (!completionHandled && !video.seeking && duration() > 0 &&
            video.currentTime >= duration() - Math.max(2, duration() * 0.001)) {
            void finishEpisode(Boolean(video.ended));
        }
    });
    on(video,'seeking',() => { xpPrev = null; });
    on(video,'seeked',writeProgress);
    on(video,'ended',() => { void finishEpisode(true); });
    on(window,'pagehide',() => {
        flushPlaybackXP(true);
        writeProgress();
        clearTimeout(oaProgressSyncTimer);
        oaProgressSyncTimer = null;
        oaProgressSyncKeepalive = true;
        void oaFlushPlayerProgressSync(playbackAccount);
    });
    on(document,'visibilitychange',() => {
        if (document.hidden) {
            // Android may hide the page before requestPictureInPicture() resolves.
            // Do not pause during that transition or the native PiP window can go blank/stop.
            const nativePipActive = document.pictureInPictureElement === video || video.webkitPresentationMode === 'picture-in-picture';
            if (prefs.pauseInBackground && !pipTransition && !nativePipActive) video.pause();
            writeProgress();
            releaseWake();
        } else keepAwake();
    });
    on(stage,'pointermove',event => {
        stage.classList.add('oa-pointer');
        // Touch pointermove can continue during Android's synthesized gesture
        // sequence; do not keep postponing the controls auto-hide timer.
        if (event.pointerType !== 'touch') reveal();
    });
    on(stage,'pointerdown',event => {
        if (!event.target.closest('.oa-panel,button')) {
            toggleMenu(false);
            toggleQuality(false);
            toggleSubtitles(false);
            setDrawer('');
        }
        stage.classList.add('oa-pointer');
        reveal();
    });
    on(stage,'focusin',event => { if (event.target.matches(':focus-visible')) { stage.classList.remove('oa-pointer'); reveal(); } });
    on(video,'click',event => { if (event.pointerType === 'mouse' || (!event.pointerType && event.sourceCapabilities?.firesTouchEvents === false)) toggle(); });
    on(video,'pointerdown',event => {
        if (event.pointerType !== 'touch' || !event.isPrimary) return;
        video.setPointerCapture(event.pointerId);
        const point = axisPoint(event,stage);
        gesture = {id:event.pointerId,x:point.x,y:point.y,volume:video.volume,swiped:false};
    });
    on(video,'pointermove',event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const point = axisPoint(event,stage);
        const delta = gesture.y-point.y;
        if (!gesture.swiped && Math.abs(delta) > 16 && Math.abs(delta) > 1.2*Math.abs(point.x-gesture.x)) gesture.swiped = true;
        if (gesture.swiped) changeVolume(gesture.volume+delta/Math.max(85,stage.clientHeight*.75));
    });
    on(video,'pointerup',event => {
        if (!gesture || gesture.id !== event.pointerId) return;
        const point = axisPoint(event,stage);
        const wasTap = !gesture.swiped && Math.hypot(point.x-gesture.x,point.y-gesture.y) < 24;
        gesture = null; reveal();
        if (!wasTap) { tap = null; return; }
        const left = point.x < point.width / 2;
        if (tap && performance.now() - tap.time < 330 && tap.left === left) {
            const delta = left ? -10 : 10;
            seek(video.currentTime+delta); announce(left ? '−10 сек.' : '+10 сек.'); tap = null;
        } else { tap = {left,time:performance.now()}; if (!menu.hidden) toggleMenu(false); }
    });
    on(video,'pointercancel',() => { gesture = null; reveal(); });
    const seekFromSlider = () => Number(seekBar.value)*duration()/1000;
    const showSeekPoint = event => {
        const point = axisPoint(event,seekBar);
        const fraction = point.width ? clamp(point.x/point.width,0,1) : 0;
        if (seekingBar) {
            seekBar.value = Math.round(fraction*1000);
            seekBar.style.setProperty('--progress',`${fraction*100}%`);
            seekBar.setAttribute('aria-valuetext',oaClock(seekFromSlider()));
        }
        previewAt(fraction*duration(),point.x);
    };
    on(seekBar,'pointerdown',event => {
        if (!event.isPrimary || event.button !== 0 || seekBar.disabled) return;
        event.preventDefault();
        seekingBar = true;
        seekBar.setPointerCapture(event.pointerId);
        showSeekPoint(event);
    });
    on(seekBar,'pointermove',event => {
        if (event.isPrimary && (seekingBar || event.pointerType !== 'touch')) showSeekPoint(event);
    });
    on(seekBar,'pointerleave',() => { if (!seekingBar) closePreview(); });
    on(seekBar,'input',() => { if (!seekingBar) seek(seekFromSlider()); });
    on(seekBar,'pointerup',event => {
        if (!event.isPrimary || !seekingBar) return;
        showSeekPoint(event);
        seekingBar = false;
        seek(seekFromSlider());
        closePreview();
        reveal();
    });
    on(seekBar,'lostpointercapture',() => {
        if (!seekingBar) return;
        seekingBar = false;
        updateProgress();
        closePreview();
        reveal();
    });
    on(document,'keydown',event => {
        const key = event.key.toLowerCase();
        if (key === 'escape' && (!menu.hidden || !qualityPanel.hidden || !subtitlePanel.hidden || openDrawer)) {
            if (!menu.hidden) { toggleMenu(false); control('menu').focus(); }
            else if (!qualityPanel.hidden) { toggleQuality(false); control('quality').focus(); }
            else if (!subtitlePanel.hidden) { toggleSubtitles(false); control('subtitles').focus(); }
            else { setDrawer(''); episodeButton.focus(); }
            reveal();
            return;
        }
        if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.('input,select,textarea,[contenteditable],.oa-settings,.oa-quality-panel')) return;
        if (key === ' ' && event.target.closest?.('button')) return;
        const actions = {' ':toggle,k:toggle,arrowleft:() => seek(video.currentTime-10),arrowright:() => seek(video.currentTime+10),arrowup:() => changeVolume(video.volume+.1),arrowdown:() => changeVolume(video.volume-.1),m:() => control('mute').click(),f:fullScreen,p:pictureInPicture,n:() => goEpisode(1)};
        if (actions[key]) { event.preventDefault(); stage.classList.remove('oa-pointer'); reveal(); actions[key](); }
    });

    const preferred = streams.findIndex((stream,index) => streamKey(stream,index) === prefs.quality);
    const master = masterIndex();
    const supported = streams.findIndex(canPlayStream);
    const initial = preferred >= 0 && canPlayStream(streams[preferred]) ? preferred
        : master >= 0 && canPlayStream(streams[master]) ? master : Math.max(0,supported);
    loadSource(initial,wantedPosition,autoplay,prefs.quality);
    refreshButtons();
    return {
        applyRemoteProgress(row) {
            if (disposed || !playbackAccount || MY_ID !== playbackAccount ||
                !oaProgressIsSyncable(row) || oaProgressSyncKey(row) !== oaProgressSyncKey({
                    animeId: anime?.id,
                    releaseKey: getAniLibertyReleaseKey(release),
                    ordinal
                })) return false;
            const remoteStamp = Number(row.updated) || 0;
            if (remoteStamp <= latestProgressStamp || !video.paused || video.seeking || seekingBar) return false;
            latestProgressStamp = remoteStamp;
            done = Boolean(row.done);
            wantedPosition = done ? 0 : Math.max(0, Number(row.position) || 0);
            if (loaded && duration()) seek(Math.min(wantedPosition, Math.max(0, duration() - .25)));
            renderDrawer();
            return true;
        },
        destroy({keepFullscreen = false} = {}) {
        flushPlaybackXP(true);
        disposed = true;
        writeProgress();
        controller.abort(); sourceController?.abort();
        clearTimeout(idleTimer); clearTimeout(feedbackTimer); clearTimeout(endTransitionTimer);
        clearInterval(progressSaveTimer); progressSaveTimer = null;
        releaseWake(); resetPreview();
        if (advertisedMedia) {
            for (const action of Object.keys(mediaHandlers)) try { navigator.mediaSession.setActionHandler(action,null); } catch (_) {}
            try { navigator.mediaSession.metadata = null; navigator.mediaSession.setPositionState(); navigator.mediaSession.playbackState = 'none'; } catch (_) {}
        }
        if (document.pictureInPictureElement === video) document.exitPictureInPicture().catch(() => {});
        if (!keepFullscreen && document.fullscreenElement === stage) document.exitFullscreen().catch(() => {});
        stage.classList.remove('oa-idle','oa-pointer','oa-playing','oa-muted','oa-has-frame');
        video.pause(); hls?.destroy(); video.removeAttribute('src'); video.load();
        stage.replaceChildren();
    } };
}

let oaDeferredInstallPrompt = null;
function oaSettingsPlayerPrefs() {
    return {...OA_PLAYER_DEFAULTS, ...oaReadPersonal(OA_PLAYER_PREFS, {})};
}
function oaSettingsInit() {
    const stats = typeof getStats === 'function' ? getStats() : {};
    const name = String(stats?.name || stats?.username || 'Пользователь OnikaAnime');
    const avatar = String(stats?.avatar_url || stats?.avatar || '');
    const xp = Math.max(0, Number(stats?.xp) || 0);
    const level = Math.floor(xp / 100) + 1;
    const nameNode = document.getElementById('oa-settings-name');
    const idNode = document.getElementById('oa-settings-account-id');
    const avatarNode = document.getElementById('oa-settings-avatar');
    const levelNode = document.getElementById('oa-settings-level');
    if (nameNode) nameNode.textContent = name;
    if (idNode) idNode.textContent = MY_ID ? 'Аккаунт · ' + String(MY_ID).slice(0,8) + '…' : 'Гостевой режим';
    if (avatarNode) {
        avatarNode.replaceChildren();
        if (avatar && /^https:\/\//i.test(avatar)) {
            const img = document.createElement('img'); img.src = avatar; img.alt = ''; img.referrerPolicy = 'no-referrer';
            img.onerror = () => { avatarNode.textContent = name.charAt(0).toUpperCase() || '?'; };
            avatarNode.append(img);
        } else avatarNode.textContent = name.charAt(0).toUpperCase() || '?';
    }
    if (levelNode) levelNode.textContent = 'Ур. ' + level;
    const session = document.getElementById('oa-settings-session');
    const dot = document.getElementById('oa-settings-session-dot');
    if (session) session.textContent = MY_ID ? 'Вы вошли в аккаунт' : 'Вы не авторизованы';
    if (dot) { dot.style.background = MY_ID ? '#55c98b' : '#888'; dot.style.boxShadow = MY_ID ? '0 0 12px #55c98b77' : 'none'; }
    const prefs = oaSettingsPlayerPrefs();
    document.querySelectorAll('[data-oa-player-pref]').forEach(input => { input.checked = Boolean(prefs[input.dataset.oaPlayerPref]); });
    const rate = document.getElementById('oa-settings-rate');
    if (rate) rate.value = String(prefs.rate || 1);
    const volume = document.getElementById('oa-settings-volume');
    const volumeValue = document.getElementById('oa-settings-volume-value');
    if (volume) volume.value = String(Math.max(0,Math.min(1,Number(prefs.volume ?? 1))));
    if (volumeValue) volumeValue.textContent = Math.round(Math.max(0,Math.min(1,Number(prefs.volume ?? 1)))*100) + '%';
}
function oaSettingsUpdatePlayerPref(input) {
    if (!input) return;
    const prefs = oaSettingsPlayerPrefs();
    const key = input.dataset.oaPlayerPref;
    if (!key || !Object.prototype.hasOwnProperty.call(OA_PLAYER_DEFAULTS,key)) return;
    prefs[key] = Boolean(input.checked);
    oaWritePersonal(OA_PLAYER_PREFS,prefs);
    showToast('Настройка сохранена');
}
function oaSettingsUpdateRate(select) {
    const prefs = oaSettingsPlayerPrefs();
    const rate = Number(select?.value);
    if (![0.5,0.75,1,1.25,1.5,1.75,2].includes(rate)) return;
    prefs.rate = rate; oaWritePersonal(OA_PLAYER_PREFS,prefs); showToast('Скорость сохранена');
}
function oaSettingsUpdateVolume(input) {
    const prefs = oaSettingsPlayerPrefs();
    const volume = Math.max(0,Math.min(1,Number(input?.value)));
    if (!Number.isFinite(volume)) return;
    prefs.volume = volume; oaWritePersonal(OA_PLAYER_PREFS,prefs);
    const label = document.getElementById('oa-settings-volume-value');
    if (label) label.textContent = Math.round(volume*100) + '%';
}
function oaShowConfirmDialog({title,message,confirmText='Подтвердить',cancelText='Отмена',danger=false}={}) {
    return new Promise(resolve => {
        const modal = document.getElementById('oa-confirm-modal');
        const heading = document.getElementById('oa-confirm-title');
        const body = document.getElementById('oa-confirm-message');
        const accept = document.getElementById('oa-confirm-accept');
        const cancel = document.getElementById('oa-confirm-cancel');
        if (!modal || !heading || !body || !accept || !cancel) {
            console.error('OnikaAnime confirm modal is missing');
            showToast('Не удалось открыть окно подтверждения. Обновите страницу.');
            resolve(false);
            return;
        }
        const previousFocus = document.activeElement;
        let settled = false;
        heading.textContent = title || 'Подтвердите действие';
        body.textContent = message || '';
        accept.textContent = confirmText;
        cancel.textContent = cancelText;
        accept.classList.toggle('oa-confirm-danger', Boolean(danger));
        modal.hidden = false;
        document.body.classList.add('oa-modal-open');
        const finish = value => {
            if (settled) return;
            settled = true;
            modal.hidden = true;
            document.body.classList.remove('oa-modal-open');
            accept.removeEventListener('click', onAccept);
            cancel.removeEventListener('click', onCancel);
            modal.removeEventListener('click', onBackdrop);
            document.removeEventListener('keydown', onKeydown);
            if (previousFocus?.isConnected) previousFocus.focus();
            resolve(value);
        };
        const onAccept = () => finish(true);
        const onCancel = () => finish(false);
        const onBackdrop = event => { if (event.target === modal) finish(false); };
        const onKeydown = event => {
            if (event.key === 'Escape') { event.preventDefault(); finish(false); }
            if (event.key === 'Enter' && !event.isComposing && !settled) {
                if (event.target !== cancel) { event.preventDefault(); finish(true); }
            }
        };
        accept.addEventListener('click', onAccept);
        cancel.addEventListener('click', onCancel);
        modal.addEventListener('click', onBackdrop);
        document.addEventListener('keydown', onKeydown);
        requestAnimationFrame(() => accept.focus());
    });
}
async function oaSettingsClearCatalogCache() {
    if (!await oaShowConfirmDialog({ title: 'Очистить кэш каталога?', message: 'Удалить сохранённые ответы каталога и карточек? История и прогресс просмотра останутся без изменений.', confirmText: 'Очистить', danger: true })) return;
    let removed = 0;
    try {
        for (let i=localStorage.length-1;i>=0;i--) {
            const key = localStorage.key(i);
            if (key && (key.startsWith('onika:api-cache:posters-v2:') || key.startsWith('onika:api-cache:v3:'))) { localStorage.removeItem(key); removed++; }
        }
        for (let i=sessionStorage.length-1;i>=0;i--) {
            const key = sessionStorage.key(i);
            if (key && key.startsWith('onika:api-cache:posters-v2:')) { sessionStorage.removeItem(key); removed++; }
        }
        if (typeof API !== 'undefined' && API._cache instanceof Map) API._cache.clear();
        showToast(removed ? 'Кэш каталога очищен' : 'Локальный кэш уже пуст');
    } catch (error) {
        console.warn('Не удалось очистить кэш каталога:',error);
        showToast('Не удалось очистить кэш');
    }
}
async function oaSettingsReload() {
    if (!await oaShowConfirmDialog({ title: 'Проверить обновления', message: 'Перезагрузить OnikaAnime и получить актуальную версию сайта?', confirmText: 'Перезагрузить' })) return;
    location.reload();
}
async function oaSettingsChangeNickname() {
    if (!MY_ID || !supabaseClient) { showToast('Сначала войдите в аккаунт'); return; }
    const modal = document.getElementById('oa-nickname-modal');
    if (!modal) { showToast('Не удалось открыть форму смены никнейма'); return; }
    const input = document.getElementById('oa-nickname-input');
    const errorBox = document.getElementById('oa-nickname-error');
    if (input) input.value = String(MY_NAME || '');
    if (errorBox) { errorBox.textContent = ''; errorBox.hidden = true; }
    modal.hidden = false;
    document.body.classList.add('oa-modal-open');
    requestAnimationFrame(() => input?.focus());
}
async function oaSettingsSubmitNickname(event) {
    event?.preventDefault();
    if (!MY_ID || !supabaseClient) { oaNicknameError('Сначала войдите в аккаунт'); return; }
    const input = document.getElementById('oa-nickname-input');
    const submit = document.getElementById('oa-nickname-submit');
    const value = String(input?.value || '').trim();
    if (value.length < 3 || value.length > 12 || !/^[a-zA-Z0-9_]+$/.test(value)) {
        oaNicknameError('Введите 3–12 символов: латиница, цифры или _');
        input?.focus(); return;
    }
    if (value === String(MY_NAME || '')) { oaSettingsCloseNickname(); return; }
    const account = MY_ID;
    if (submit) { submit.disabled = true; submit.textContent = 'Сохраняем…'; }
    if (input) input.disabled = true;
    oaNicknameError('');
    try {
        const { data: existing, error: checkError } = await supabaseClient
            .from('users').select('id').ilike('name', value).neq('id', account).limit(1);
        if (checkError) throw checkError;
        if (existing?.length) { oaNicknameError('Этот никнейм уже занят'); return; }

        // UPDATE + SELECT: Supabase can return no error while RLS filters out the row.
        const { data: updatedUser, error: updateError } = await supabaseClient
            .from('users')
            .update({ name: value })
            .eq('id', account)
            .select('id,name')
            .maybeSingle();
        if (updateError) throw updateError;
        if (!updatedUser || updatedUser.id !== account || updatedUser.name !== value) {
            throw new Error('Профиль не был обновлён. Проверьте вход в аккаунт и права доступа.');
        }

        MY_NAME = updatedUser.name;
        const stats = getStats();
        stats.name = updatedUser.name;
        stats.username = updatedUser.name;
        saveStats(stats);

        // Auth metadata is secondary. The public profile name is stored in public.users.name.
        const { error: metadataError } = await supabaseClient.auth.updateUser({ data: { nickname: value } });
        if (metadataError) console.warn('Не удалось обновить nickname в метаданных авторизации:', metadataError);

        const profileName = document.getElementById('tg-name');
        if (profileName) {
            const nameText = profileName.querySelector('#tg-name-text');
            if (nameText) nameText.textContent = updatedUser.name;
            else profileName.textContent = updatedUser.name;
        }
        oaSettingsInit();
        await loadProfileData();
        if (account !== MY_ID) return;
        oaSettingsCloseNickname();
        showToast('Никнейм успешно изменён');
    } catch (error) {
        console.error('Nickname update failed:', error);
        oaNicknameError(error?.message || 'Не удалось изменить никнейм');
    } finally {
        if (submit) { submit.disabled = false; submit.textContent = 'Сохранить никнейм'; }
        if (input) input.disabled = false;
    }
}
function oaNicknameError(message) {
    const box = document.getElementById('oa-nickname-error');
    if (!box) { if (message) showToast(message); return; }
    box.textContent = message || '';
    box.hidden = !message;
}
function oaSettingsCloseNickname() {
    const modal = document.getElementById('oa-nickname-modal');
    if (modal) modal.hidden = true;
    document.body.classList.remove('oa-modal-open');
}
async function oaSettingsResetPassword() {
    if (!supabaseClient || !MY_ID) { showToast('Сначала войдите в аккаунт'); return; }
    try {
        const {data,error} = await supabaseClient.auth.getUser();
        if (error) throw error;
        const email = data?.user?.email;
        if (!email) { showToast('У аккаунта не найден email'); return; }
        if (!await oaShowConfirmDialog({ title: 'Восстановление пароля', message: 'Отправить ссылку для смены пароля на ' + email + '?', confirmText: 'Отправить' })) return;
        const redirectTo = location.origin + location.pathname;
        const {error:resetError} = await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo});
        if (resetError) throw resetError;
        showToast('Ссылка для смены пароля отправлена на почту');
    } catch (error) {
        console.error('Password recovery request failed:',error);
        showToast(error?.message || 'Не удалось отправить ссылку');
    }
}
function oaSettingsShowPasswordRecovery() {
    const modal = document.getElementById('oa-password-recovery-modal');
    if (!modal) { showToast('Откройте ссылку восстановления на этом устройстве ещё раз'); return; }
    modal.hidden = false;
    modal.querySelector('input')?.focus();
}
function oaSettingsClosePasswordRecovery() {
    const modal = document.getElementById('oa-password-recovery-modal');
    if (modal) modal.hidden = true;
}
async function oaSettingsSubmitNewPassword(event) {
    event?.preventDefault();
    const password = document.getElementById('oa-recovery-password')?.value || '';
    const confirmPassword = document.getElementById('oa-recovery-password-confirm')?.value || '';
    if (password.length < 6) { showToast('Пароль должен содержать минимум 6 символов'); return; }
    if (password !== confirmPassword) { showToast('Пароли не совпадают'); return; }
    const button = document.getElementById('oa-recovery-submit');
    if (button) { button.disabled = true; button.textContent = 'Сохраняем…'; }
    try {
        const {error} = await supabaseClient.auth.updateUser({password});
        if (error) throw error;
        oaSettingsClosePasswordRecovery();
        showToast('Пароль успешно изменён');
    } catch (error) {
        console.error('Password update failed:',error);
        showToast(error?.message || 'Не удалось изменить пароль');
    } finally {
        if (button) { button.disabled = false; button.textContent = 'Сохранить пароль'; }
    }
}
async function oaSettingsSignOut() {
    if (!MY_ID) { showToast('Вы уже вышли из аккаунта'); return; }
    if (!await oaShowConfirmDialog({ title: 'Выйти из аккаунта?', message: 'Завершить текущую сессию на этом устройстве?', confirmText: 'Выйти', danger: true })) return;
    await signOut();
}
async function oaInstallApp() {
    const promptEvent = oaDeferredInstallPrompt;
    if (!promptEvent) {
        showToast('Установка пока недоступна в этом браузере');
        return;
    }
    const button = document.getElementById('oa-install-app');
    if (button) button.disabled = true;
    try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === 'accepted') showToast('OnikaAnime добавлен на устройство');
    } catch (error) {
        console.warn('Не удалось открыть установку PWA:', error);
        showToast('Не удалось начать установку');
    } finally {
        oaDeferredInstallPrompt = null;
        if (button) { button.hidden = true; button.disabled = false; }
    }
}
window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    oaDeferredInstallPrompt = event;
    const button = document.getElementById('oa-install-app');
    if (button) button.hidden = false;
});
window.addEventListener('appinstalled', () => {
    oaDeferredInstallPrompt = null;
    const button = document.getElementById('oa-install-app');
    if (button) button.hidden = true;
    showToast('OnikaAnime установлен');
});

if ('serviceWorker' in navigator && isSecureContext) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register(new URL('player-sw.js',OA_SOURCE_BASE)).catch(error => console.warn('Кэш плеера недоступен',error));
    },{once:true});
}

// ==========================================
// 10. КАТАЛОГ
// ==========================================
function initCatalogFilters() {
    const gc = document.getElementById('genre-filters');
    if (!gc) return;
    let h = `<div class="genre-pill ripple-btn active" onclick="setGenreFilter('', this)"><div class="dot"></div>Все</div>`;
    GENRES.forEach(g => {
        h += `<div class="genre-pill ripple-btn" onclick="setGenreFilter('${escapeHTML(g.name)}', this)">${escapeHTML(g.ru)}</div>`;
    });
    gc.innerHTML = h;
}

function setGenreFilter(genreName, btn) {
    currentFilters.genre = genreName;
    document.querySelectorAll('#genre-filters .genre-pill').forEach(el => el.classList.remove('active'));
    if (btn) btn.classList.add('active');
    if (genreName === '' && btn) btn.innerHTML = '<div class="dot"></div>Все';
    loadCatalog(true);
}

function searchAnime() {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
        const input = document.getElementById('search-input');
        currentFilters.search = input ? input.value.trim() : '';
        loadCatalog(true);
    }, 400);
}

function openFilterModal(type) {
    const modal = document.getElementById('filterModal');
    const title = document.getElementById('filter-modal-title');
    const container = document.getElementById('filter-options-container');
    let options = [], currentVal = currentFilters[type];
    if (type === 'year') { options = YEARS; title.textContent = 'Год выхода'; }
    if (type === 'status') { options = STATUSES; title.textContent = 'Статус'; }
    if (type === 'sort') { options = SORTS; title.textContent = 'Сортировка'; }
    let h = `<button class="filter-option-btn ${currentVal === '' ? 'active' : ''}" onclick="applyFilter('${type}', '')">Любой</button>`;
    options.forEach(o => {
        h += `<button class="filter-option-btn ${currentVal === o.id ? 'active' : ''}" onclick="applyFilter('${type}', '${o.id}')">${escapeHTML(o.name)}</button>`;
    });
    container.innerHTML = h;
    modal.classList.add('active');
}

function applyFilter(type, value) {
    currentFilters[type] = value;
    closeModal('filterModal');
    const btnId = type === 'year' ? 'filter-btn-year' : type === 'status' ? 'filter-btn-status' : 'filter-btn-sort';
    const btn = document.getElementById(btnId);
    let name = 'Любой';
    if (value) {
        const list = type === 'year' ? YEARS : type === 'status' ? STATUSES : SORTS;
        name = list.find(o => o.id === value)?.name || 'Любой';
    } else name = type === 'year' ? 'Год' : type === 'status' ? 'Статус' : 'Сортировка';
    if (btn) btn.innerHTML = `${name} ⌄`;
    loadCatalog(true);
}

async function loadCatalog(reset = false, keepPage = false) {
    if (isCatalogLoading && !reset) return;
    isCatalogLoading = true;
    const myVersion = ++catalogRequestVersion;
    const ctrl = makeAbort('catalog');
    const grid = document.getElementById('catalog-grid');
    const lm = document.getElementById('load-more-btn');
    if (!grid) { isCatalogLoading = false; return; }

    if (reset) {
        grid.innerHTML = Skeletons.cards(6);
        hasMoreCatalog = true;
        if (!keepPage) catalogPage = 1;
        const oldPagination = document.getElementById('catalog-pagination');
        if (oldPagination) oldPagination.style.display = 'none';
    }
    // Навигация по страницам заменяет прежнюю кнопку дозагрузки.
    if (lm) lm.style.display = 'none';

    try {
        const pageSize = window.matchMedia('(min-width: 900px)').matches ? 24 : 30;
        const items = await API.getCatalog(catalogPage, pageSize, currentFilters, ctrl.signal);
        await applyCustomAnimeImagesBatch(items);
        if (myVersion !== catalogRequestVersion) return;
        if (reset) grid.innerHTML = '';
        if (!items || items.length === 0) {
            if (reset) grid.innerHTML = '<div class="loading-text">Ничего не найдено</div>';
            hasMoreCatalog = false;
            renderCatalogPagination();
            return;
        }
        items.forEach(anime => renderCatalogCard(anime, grid));
        hasMoreCatalog = items.length >= pageSize;
        renderCatalogPagination();
    } catch (e) {
        if (e.name === 'AbortError' || myVersion !== catalogRequestVersion) return;
        console.error(e);
        if (reset) {
            grid.innerHTML = '<div class="loading-text" style="color:#ff4444;">Ошибка загрузки</div>';
        }
        hasMoreCatalog = false;
        renderCatalogPagination();
    } finally {
        // Завершившийся старый запрос не должен разблокировать новый.
        if (myVersion === catalogRequestVersion) isCatalogLoading = false;
    }
}

function renderCatalogPagination() {
    const grid = document.getElementById('catalog-grid');
    if (!grid) return;
    const oldLoadMore = document.getElementById('load-more-btn');
    if (oldLoadMore) oldLoadMore.style.display = 'none';

    let nav = document.getElementById('catalog-pagination');
    if (!nav) {
        nav = document.createElement('nav');
        nav.id = 'catalog-pagination';
        nav.setAttribute('aria-label', 'Страницы каталога');
        nav.style.cssText = 'display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:8px;margin:24px 0 32px;padding:0 12px;';
        grid.insertAdjacentElement('afterend', nav);
    }
    if (catalogPage === 1 && !hasMoreCatalog) {
        nav.replaceChildren();
        nav.style.display = 'none';
        return;
    }

    nav.style.display = 'flex';
    const buttonStyle = 'min-width:42px;height:42px;padding:0 12px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:#171720;color:#d7d7e0;font:600 15px Arial,sans-serif;cursor:pointer;';
    const currentStyle = 'min-width:42px;height:42px;padding:0 12px;border:1px solid #6b63ff;border-radius:12px;background:#5b5bff;color:#fff;font:700 15px Arial,sans-serif;';
    let html = '';
    if (catalogPage > 1) html += `<button type="button" style="${buttonStyle}" onclick="goToCatalogPage(${catalogPage - 1})" aria-label="Предыдущая страница">‹</button>`;
    const first = Math.max(1, catalogPage - 2);
    const last = catalogPage + (hasMoreCatalog ? 2 : 0);
    for (let page = first; page <= last; page++) {
        const active = page === catalogPage;
        html += `<button type="button" style="${active ? currentStyle : buttonStyle}" ${active ? 'aria-current="page" disabled' : `onclick="goToCatalogPage(${page})"`}>${page}</button>`;
    }
    if (hasMoreCatalog) html += `<button type="button" style="${buttonStyle}" onclick="goToCatalogPage(${catalogPage + 1})" aria-label="Следующая страница">›</button>`;
    nav.innerHTML = html;
}

function goToCatalogPage(page) {
    const target = Math.floor(Number(page));
    if (!Number.isFinite(target) || target < 1 || target === catalogPage || isCatalogLoading) return;
    if (target > catalogPage && !hasMoreCatalog) return;
    catalogPage = target;
    loadCatalog(true, true);
}

function loadMoreCatalog() {
    // Совместимость с оставшейся в HTML старой кнопкой.
    if (hasMoreCatalog && !isCatalogLoading) goToCatalogPage(catalogPage + 1);
}

function renderCatalogCard(anime, grid) {
    const title = escapeHTML(anime.title_ru);
    let img = safeUrl(anime.images?.jpg?.image_url);
    if (!img) img = PLACEHOLDER_POSTER;
    const score = anime.score && Number(anime.score) > 0 ? Number(anime.score).toFixed(1) : '?';
    grid.insertAdjacentHTML('beforeend', `<div class="catalog-card fade-in" onclick="openAnimeDetail('${escapeHTML(anime.id)}', 'catalog')"><img class="catalog-card-img" src="${escapeHTML(img)}" ${oaPosterFallbackAttr(anime, img)} loading="lazy" decoding="async" fetchpriority="low" onerror="oaUseNextPoster(this)"><div style="position:absolute;top:8px;right:8px;background:rgba(0,0,0,0.7);padding:2px 6px;border-radius:6px;font-size:10px;color:#ffd700;font-weight:bold;display:flex;align-items:center;gap:2px;"><svg class="icon-star" style="width:10px;height:10px;"><use href="#oa-star"></use></svg> ${score}</div>${oaAgeBadge(anime, 'top-left')}<div class="catalog-card-title">${title}</div></div>`);
}

function loadMoreCatalog() {
    if (!hasMoreCatalog || isCatalogLoading) return;
    catalogPage++;
    loadCatalog(false);
}

function oaDetailRecommendationAllowed(row) {
    const kind = oaShikiCode(row?.kind);
    return (kind === 'tv' || kind === 'movie') && oaShikiListed(row);
}

function oaDetailRecommendationRows(rows, currentId, nested = false) {
    const seen = new Set([currentId]);
    return (Array.isArray(rows) ? rows : []).flatMap(entry => {
        const row = nested ? entry?.anime : entry?.anime || entry;
        const sid = String(row?.id ?? '');
        if (!/^[1-9]\d*$/.test(sid) || seen.has(sid) || !oaDetailRecommendationAllowed(row)) return [];
        seen.add(sid);
        return [row];
    });
}

function oaRenderDetailRecommendations(section, rows) {
    const lane = section.querySelector('.oa-detail-recommendation-list');
    for (const row of rows) {
        const anime = applyCustomAnimeImages(normalizeAnime(row));
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'oa-detail-recommendation-card';
        card.addEventListener('click', () => openAnimeDetail(anime.id, 'detail'));
        const image = document.createElement('img');
        const posters = [...new Set((anime.posterCandidates || []).map(safeUrl).filter(Boolean))];
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        image.addEventListener('error', () => {
            const next = posters.shift() || PLACEHOLDER_POSTER;
            if (image.getAttribute('src') !== next) image.src = next;
        });
        image.src = posters.shift() || PLACEHOLDER_POSTER;
        const title = document.createElement('span');
        title.className = 'oa-detail-recommendation-title';
        title.textContent = anime.title_ru;
        card.append(image, title);
        const age = OA_SHIKI_AGES.get(anime.contentRating);
        if (age) {
            const badge = document.createElement('span');
            badge.className = 'oa-age oa-age--top-right';
            badge.textContent = age;
            card.append(badge);
        }
        lane.append(card);
    }
    section.hidden = !lane.childElementCount;
}

async function oaLoadDetailRecommendations(anime, container, request, controller) {
    const sid = String(anime.shikimoriId ?? '');
    if (!/^[1-9]\d*$/.test(sid)) return;
    const { signal } = controller;
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
        const [relatedResult, similarResult] = await Promise.allSettled([
            API_Shikimori.request(`/animes/${sid}/related`, signal),
            API_Shikimori.request(`/animes/${sid}/similar`, signal)
        ]);
        if (container.oaDetailRequest !== request) return;
        const related = oaDetailRecommendationRows(relatedResult.value, sid, true);
        const relatedIds = new Set(related.map(row => String(row.id)));
        const similar = oaDetailRecommendationRows(similarResult.value, sid)
            .filter(row => !relatedIds.has(String(row.id)));
        const candidates = [...related, ...similar];
        const ids = candidates.map(row => String(row.id));
        let metadata = new Map();
        if (ids.length && !signal.aborted) {
            try { metadata = await API_Shikimori.listMetadata(ids.slice(0, 50), signal); }
            catch { /* Optional metadata must not hide available cards. */ }
        }
        if (container.oaDetailRequest !== request) return;
        const prepare = rows => rows.map(row => {
            const extra = metadata.get(String(row.id));
            return extra ? { ...row, poster: extra.poster || row.poster, contentRating: oaShikiRating(extra) || oaShikiRating(row),
                genres: extra.genres?.length ? extra.genres : row.genres } : row;
        }).filter(oaDetailRecommendationAllowed).slice(0, 12);
        oaRenderDetailRecommendations(container.querySelector('#oa-detail-related'), prepare(related));
        oaRenderDetailRecommendations(container.querySelector('#oa-detail-similar'), prepare(similar));
    } finally {
        clearTimeout(timer);
    }
}

const DETAIL_STATUS_LABELS = new Map([
    ['released', 'Вышел'], ['завершено', 'Вышел'], ['завершен', 'Вышел'], ['завершён', 'Вышел'], ['вышел', 'Вышел'],
    ['ongoing', 'Выходит'], ['онгоинг', 'Выходит'], ['выходит', 'Выходит'],
    ['anons', 'Анонс'], ['announced', 'Анонс'], ['анонс', 'Анонс'],
    ['not yet aired', 'Анонс'], ['not yet released', 'Анонс'], ['upcoming', 'Анонс'], ['planned', 'Анонс']
]);

function oaGetDetailStatusLabel(anime) {
    const raw = anime?.status?.name || anime?.status?.label || anime?.status || '';
    const normalized = String(raw).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    return DETAIL_STATUS_LABELS.get(normalized) || '';
}

function selectDetailFrames(anime) {
    const frames = [...new Set((anime.screenshots || []).map(safeUrl).filter(Boolean))];
    // У «Унесённых призраками» второй кадр показывает машину на фоне пейзажа.
    if (getAnimeShikimoriId(anime) === '199' && frames.length > 1) frames.shift();
    return frames;
}

let oaDetailGalleryState = null;
function oaRenderDetailLightbox() {
    const state = oaDetailGalleryState;
    const modal = document.getElementById('oa-detail-lightbox');
    if (!state || !modal) return;
    const image = modal.querySelector('img');
    image.src = state.urls[state.index];
    image.alt = `Кадр ${state.index + 1} из ${state.urls.length}`;
    modal.querySelector('[data-gallery-count]').textContent = `${state.index + 1} / ${state.urls.length}`;
    modal.querySelector('[data-gallery-prev]').disabled = state.urls.length < 2;
    modal.querySelector('[data-gallery-next]').disabled = state.urls.length < 2;
}
function oaOpenDetailLightbox(index) {
    const urls = [...document.querySelectorAll('#detail-content .oa-detail-frame img')].map(img => img.currentSrc || img.src).filter(Boolean);
    if (!urls.length || !Number.isInteger(index) || index < 0 || index >= urls.length) return;
    const modal = document.getElementById('oa-detail-lightbox');
    if (!modal) return;
    oaDetailGalleryState = {urls,index,returnFocus:document.activeElement};
    modal.hidden = false;
    document.body.classList.add('oa-detail-lightbox-open');
    oaRenderDetailLightbox();
    modal.querySelector('[data-gallery-close]')?.focus();
    document.addEventListener('keydown',oaDetailLightboxKeydown);
}
function oaStepDetailLightbox(delta) {
    if (!oaDetailGalleryState) return;
    const total = oaDetailGalleryState.urls.length;
    oaDetailGalleryState.index = (oaDetailGalleryState.index + delta + total) % total;
    oaRenderDetailLightbox();
}
function oaCloseDetailLightbox() {
    const modal = document.getElementById('oa-detail-lightbox');
    if (!modal || !oaDetailGalleryState) return;
    const focus = oaDetailGalleryState.returnFocus;
    oaDetailGalleryState = null;
    modal.hidden = true;
    modal.querySelector('img').removeAttribute('src');
    document.body.classList.remove('oa-detail-lightbox-open');
    document.removeEventListener('keydown',oaDetailLightboxKeydown);
    if (focus?.isConnected) focus.focus();
}
function oaDetailLightboxKeydown(event) {
    if (!oaDetailGalleryState) return;
    if (event.key === 'Escape') { event.preventDefault(); oaCloseDetailLightbox(); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); oaStepDetailLightbox(-1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); oaStepDetailLightbox(1); }
}
const OA_COMMENT_CENSOR_ROOTS = [
    'пизд','хуйн','хуя','хуе','хуё','хуи','хую','хуй','хер','еба','ебл','ебн','ебу','ебись','ёбан','ёбн','бля','бляд',
    'заеб','уеб','уёб','мудак','мудил','гандон','залуп','сучк','сука','пидор','пидар','чмо',
    'fuck','shit','bitch','asshole','dick','cunt'
];
function oaNormalizeCommentWord(value) {
    const lookalikes = {'0':'о','1':'и','3':'з','4':'ч','6':'б','8':'в','a':'а','c':'с','e':'е','k':'к','m':'м','o':'о','p':'р','t':'т','x':'х','y':'у'};
    return String(value || '').toLowerCase().normalize('NFKC')
        .replace(/[013468acekmoptxy]/g,char => lookalikes[char] || char)
        .replace(/[^\p{L}\p{N}]/gu,'')
        .replace(/ё/g,'е');
}
function oaCensorCommentText(value) {
    let censored = false;
    const text = String(value ?? '').replace(/[\p{L}\p{N}]+(?:[._*~!@#$%^&+=-][\p{L}\p{N}]+)*/gu, token => {
        const normalized = oaNormalizeCommentWord(token);
        if (!normalized || !OA_COMMENT_CENSOR_ROOTS.some(root => normalized.startsWith(oaNormalizeCommentWord(root)))) return token;
        censored = true;
        return '***';
    });
    return {text,censored};
}
function oaTrailerPlayerUrl(video) {
    const raw = String(video?.url || video?.player_url || video?.playerUrl || '').trim();
    if (!raw) return '';
    try {
        const url = new URL(raw);
        if (url.protocol !== 'https:' || !['youtube-nocookie.com','www.youtube-nocookie.com'].includes(url.hostname.toLowerCase())) return '';
        const id = url.pathname.split('/').filter(Boolean).pop() || '';
        if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return '';
        return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}`;
    } catch (_) { return ''; }
}
async function oaLoadDetailTrailer(anime, container, request, signal) {
    const section = container.querySelector('#oa-detail-trailer');
    const content = section?.querySelector('.oa-detail-trailer-content');
    if (!section || !content || !BACKEND_URL) return;
    const title = String(anime?.title_en || anime?.title_ru || anime?.title || '').trim();
    if (title.length < 2) return;
    const aired = String(anime?.aired_on || anime?.airedOn || anime?.season || '');
    const yearMatch = aired.match(/(?:^|\\D)(20\\d{2}|19\\d{2})(?:\\D|$)/);
    const year = yearMatch ? yearMatch[1] : '';
    const showUnavailable = (message) => {
        if (signal?.aborted || container.oaDetailRequest !== request) return;
        const note = document.createElement('p');
        note.className = 'oa-detail-trailer-unavailable';
        note.textContent = message;
        content.replaceChildren(note);
    };
    try {
        const endpoint = new URL('/api/youtube/trailer', BACKEND_URL);
        endpoint.searchParams.set('title', title);
        if (year) endpoint.searchParams.set('year', year);
        const response = await oaApiFetch(endpoint.toString(), { signal });
        if (signal?.aborted || container.oaDetailRequest !== request) return;
        if (!response.ok) throw new Error('YouTube API HTTP ' + response.status);
        const data = await response.json();
        const videos = Array.isArray(data?.videos) ? data.videos : [];
        const trailer = videos.find(video => oaTrailerPlayerUrl(video));
        if (!trailer) {
            showUnavailable('YouTube-трейлер для этого аниме пока не найден.');
            return;
        }
        const playerUrl = oaTrailerPlayerUrl(trailer);
        const preview = document.createElement('button');
        preview.type = 'button';
        preview.className = 'oa-detail-trailer-preview';
        preview.setAttribute('aria-label', 'Воспроизвести трейлер');
        const image = document.createElement('img');
        const thumbnail = safeUrl(trailer.thumbnail || '') || safeUrl(anime.images?.jpg?.large_image_url || anime.images?.jpg?.image_url);
        if (thumbnail) { image.src = thumbnail; image.alt = ''; image.loading = 'lazy'; }
        const play = document.createElement('span');
        play.className = 'oa-detail-trailer-play';
        play.setAttribute('aria-hidden', 'true');
        play.textContent = '▶';
        const badge = document.createElement('span');
        badge.className = 'oa-detail-trailer-badge';
        badge.textContent = '▣ ТРЕЙЛЕР';
        const label = document.createElement('span');
        label.className = 'oa-detail-trailer-label';
        label.textContent = String(trailer.title || 'Смотреть трейлер');
        preview.append(image, badge, play, label);
        preview.addEventListener('click', () => {
            if (signal?.aborted || container.oaDetailRequest !== request) return;
            const frame = document.createElement('iframe');
            frame.className = 'oa-detail-trailer-frame';
            frame.src = playerUrl;
            frame.title = String(trailer.title || 'Трейлер: ' + title);
            frame.loading = 'lazy';
            frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share';
            frame.referrerPolicy = 'strict-origin-when-cross-origin';
            frame.allowFullscreen = true;
            content.replaceChildren(frame);
        }, { once: true });
        content.replaceChildren(preview);
        section.hidden = false;
    } catch (error) {
        if (error?.name === 'AbortError' || signal?.aborted || container.oaDetailRequest !== request) return;
        console.warn('YouTube trailer unavailable:', error);
        showUnavailable('Не удалось загрузить трейлер. Попробуйте позже.');
    }
}

async function oaLoadCommentIdentityData(userIds) {
    const ids = [...new Set((userIds || []).map(id => String(id || '')).filter(id => /^[0-9a-f-]{36}$/i.test(id)))];
    const result = new Map();
    if (!supabaseClient || !ids.length) return result;
    try {
        const { data: users, error } = await supabaseClient.from('users')
            .select('id,active_title,active_badge').in('id', ids);
        if (error) throw error;
        const titleIds = [...new Set((users || []).map(user => user.active_title).filter(Boolean).map(String))];
        const badgeIds = [...new Set((users || []).map(user => user.active_badge).filter(Boolean).map(String))];
        const [titlesResult, badgesResult] = await Promise.all([
            titleIds.length ? supabaseClient.from('titles').select('id,name,color,is_animated,animation_key').in('id', titleIds) : Promise.resolve({data:[],error:null}),
            badgeIds.length ? supabaseClient.from('badges').select('id,image_url').in('id', badgeIds) : Promise.resolve({data:[],error:null})
        ]);
        if (titlesResult.error) console.warn('Comment title lookup failed:', titlesResult.error);
        if (badgesResult.error) console.warn('Comment badge lookup failed:', badgesResult.error);
        const titles = new Map((titlesResult.data || []).map(title => [String(title.id), title]));
        const badges = new Map((badgesResult.data || []).map(badge => [String(badge.id), safeUrl(badge.image_url || '')]));
        for (const user of users || []) {
            result.set(String(user.id), {
                title: user.active_title ? titles.get(String(user.active_title)) || null : null,
                badgeUrl: user.active_badge ? badges.get(String(user.active_badge)) || '' : ''
            });
        }
    } catch (error) {
        console.warn('Comment identity lookup failed:', error);
    }
    return result;
}

function oaRenderDetailComments(rows, mode = 'newest', account = null) {
    const sorted = [...rows].sort((a,b) => {
        const diff = (Date.parse(a.created_at || '') || 0) - (Date.parse(b.created_at || '') || 0);
        return mode === 'oldest' ? diff : -diff;
    });
    if (!sorted.length) return '<p class="oa-detail-comments-empty">Пока нет комментариев. Будь первым!</p>';
    return sorted.map(comment => {
        const avatar = safeUrl(comment.user_avatar || '');
        const initial = escapeHTML(String(comment.user_name || 'Пользователь').trim().slice(0,1).toUpperCase() || '?');
        const dateValue = Date.parse(comment.created_at || '');
        const date = Number.isFinite(dateValue) ? new Date(dateValue).toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:'numeric'}) : '';
        const own = !!account && String(comment.user_id) === String(account);
        const userId = comment.user_id ? String(comment.user_id) : '';
        const identity = comment.identity || {};
        const title = identity.title;
        const titleHtml = title ? (title.is_animated
            ? `<span class="oa-comment-user-title animated-title" data-title="${escapeHTML(title.animation_key || 'gold')}"><span class="title-text">${escapeHTML(title.name || '')}</span></span>`
            : `<span class="oa-comment-user-title" style="--oa-comment-title-color:${escapeHTML(title.color || '#b9a2ff')}">${escapeHTML(title.name || '')}</span>`) : '';
        const badgeUrl = safeUrl(identity.badgeUrl || '');
        const badgeHtml = badgeUrl ? `<img class="oa-comment-user-badge" src="${escapeHTML(badgeUrl)}" alt="" loading="lazy" onerror="this.remove()">` : '';
        const isPremium = !!comment.is_premium;
        const premiumHtml = isPremium ? oaPremiumIdentityMarkup(true, true) : '';
        const titleInNameLine = isPremium ? '' : titleHtml;
        const titleBelowPremium = isPremium && titleHtml ? `<div class="oa-comment-title-line">${titleHtml}</div>` : '';
        return `<article class="oa-detail-comment" data-comment-row="${Number(comment.id)}" ${userId ? `data-comment-user-id="${escapeHTML(userId)}" role="link" tabindex="0" aria-label="Открыть профиль пользователя ${escapeHTML(comment.user_name || 'Пользователь')}"` : ''}>
            <div class="oa-detail-comment-avatar">${avatar ? `<img src="${escapeHTML(avatar)}" alt="" loading="lazy" onerror="this.remove()">` : initial}</div>
            <div class="oa-detail-comment-content">
                <header>
                    <div class="oa-comment-identity">
                        <div class="oa-comment-name-line">${premiumHtml}${titleInNameLine}<span class="oa-detail-comment-name"><span>${escapeHTML(comment.user_name || 'Пользователь')}</span></span>${badgeHtml}</div>
                        ${titleBelowPremium}
                    </div>
                    ${own ? `<button type="button" class="oa-detail-comment-delete" data-delete-comment="${Number(comment.id)}" aria-label="Удалить отзыв" title="Удалить отзыв">×</button>` : ''}
                </header>
                <p>${escapeHTML(oaCensorCommentText(comment.text || '').text)}</p>
                <footer class="oa-comment-footer"><time>${escapeHTML(date)}</time></footer>
            </div>
        </article>`;
    }).join('');
}
async function oaDeleteAnimeComment(button) {
    const commentId = Number(button?.dataset.deleteComment);
    const account = MY_ID;
    if (!Number.isSafeInteger(commentId) || commentId < 1 || !account || !supabaseClient) return;
    if (!await oaShowConfirmDialog({
        title: 'Удалить отзыв?',
        message: 'Отзыв будет удалён без возможности восстановления.',
        confirmText: 'Удалить',
        cancelText: 'Оставить',
        danger: true
    })) return;
    button.disabled = true;
    try {
        const {data,error} = await supabaseClient.from('anime_comments').delete()
            .eq('id',commentId).eq('user_id',account).select('id').maybeSingle();
        if (error) throw error;
        if (!data?.id) throw new Error('Комментарий не найден или уже удалён');
        document.querySelector(`[data-comment-row="${commentId}"]`)?.remove();
        const list = document.getElementById('oa-detail-comments-list');
        if (list && !list.querySelector('.oa-detail-comment')) list.innerHTML = '<p class="oa-detail-comments-empty">Пока нет комментариев. Будь первым!</p>';
        showToast('Отзыв удалён');
    } catch (error) {
        console.warn('Comment delete failed:',error);
        showToast('Не удалось удалить отзыв');
        if (button.isConnected) button.disabled = false;
    }
}
async function oaLoadDetailMetadata(anime, container, request, signal) {
    const sid = String(getAnimeShikimoriId(anime) || '');
    if (!/^[1-9]\d*$/.test(sid)) return;
    const [detailsResult, rolesResult] = await Promise.allSettled([
        API_Shikimori.request(`/animes/${sid}`,signal),
        API_Shikimori.request(`/animes/${sid}/roles`,signal)
    ]);
    if (signal?.aborted || container.oaDetailRequest !== request) return;
    const details = detailsResult.status === 'fulfilled' && detailsResult.value && typeof detailsResult.value === 'object'
        ? detailsResult.value : null;
    if (details) {
        const studios = (Array.isArray(details.studios) ? details.studios : [])
            .map(studio => studio?.name || studio?.filtered_name).filter(Boolean);
        const kindLabels = {tv:'ТВ',movie:'Фильм',ova:'OVA',ona:'ONA',special:'Спецвыпуск',music:'Клип',tv_special:'ТВ-спецвыпуск'};
        const status = DETAIL_STATUS_LABELS.get(String(details.status || anime.status || '').trim().toLowerCase()) || details.status || anime.status;
        const date = details.aired_on || details.released_on || anime.premiereDate;
        const rows = [
            ['Тип',kindLabels[oaShikiCode(details.kind || anime.kind)] || details.kind || anime.kind],
            ['Студия',studios.join(', ')],
            ['Первоисточник',details.source],
            ['Длительность',Number(details.duration) > 0 ? `${details.duration} мин.` : ''],
            ['Премьера',date && /^\d{4}-\d{2}-\d{2}/.test(date) ? new Date(date).toLocaleDateString('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}) : ''],
            ['Статус',status],
            ['Эпизоды',details.episodes ? String(details.episodes) : anime.episodes && anime.episodes !== '?' ? String(anime.episodes) : '']
        ].filter(([,value]) => value !== null && value !== undefined && String(value).trim());
        const section = container.querySelector('#oa-detail-info');
        const grid = section?.querySelector('.oa-detail-info-grid');
        if (grid && rows.length) {
            grid.innerHTML = rows.map(([label,value]) => `<div class="oa-detail-info-item"><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>`).join('');
            section.hidden = false;
        }
        const countLabel = container.querySelector('#oa-detail-rating-count');
        const count = getAnimeRatingVotes(details);
        if (countLabel && count > 0) {
            anime.ratingVotes = count;
            countLabel.textContent = formatAnimeRatingVotes(count);
            countLabel.hidden = false;
        }
    }
    if (rolesResult.status === 'fulfilled' && Array.isArray(rolesResult.value)) {
        const seen = new Set();
        const characters = rolesResult.value.flatMap(row => {
            const character = row?.character;
            const name = character?.russian || character?.name;
            const image = safeUrl(character?.image?.original || character?.image?.preview);
            const key = String(character?.id || name || '');
            if (!name || seen.has(key)) return [];
            seen.add(key);
            const roles = Array.isArray(row.roles_russian) ? row.roles_russian : Array.isArray(row.roles) ? row.roles : [];
            return [{name,image,role:roles.join(', ')}];
        }).slice(0,12);
        const section = container.querySelector('#oa-detail-characters');
        const lane = section?.querySelector('.oa-detail-character-list');
        if (lane && characters.length) {
            lane.innerHTML = characters.map(character => `<article class="oa-detail-character">
                <div class="oa-detail-character-image">${character.image ? `<img src="${escapeHTML(character.image)}" alt="" loading="lazy" onerror="this.remove()">` : '<span aria-hidden="true">✦</span>'}</div>
                <strong>${escapeHTML(character.name)}</strong>
                ${character.role ? `<small>${escapeHTML(character.role)}</small>` : ''}
            </article>`).join('');
            section.hidden = false;
        }
    }
}

function oaDetailEpisodeNumbers(anime) {
    const count = (value, minimum) => {
        if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value.trim()))) return null;
        const number = Number(value);
        return Number.isSafeInteger(number) && number >= minimum ? number : null;
    };
    const first = (minimum, ...values) => values.map(value => count(value, minimum)).find(value => value !== null) ?? null;
    const total = first(1, anime.episodes, anime.episodes_count, anime.episodesCount, anime.totalEpisodes, anime.total_episodes);
    const status = String(anime.status || '').toLowerCase().replace(/_/g, ' ');
    const completed = ['released', 'finished', 'finished airing', 'completed', 'вышел', 'завершено'].includes(status);
    const upcoming = ['anons', 'announced', 'not yet aired', 'not yet released', 'upcoming', 'анонс'].includes(status);
    const next = first(1, anime.nextAiringEpisode?.episode, anime.next_airing_episode?.episode);
    const aired = completed && total !== null ? total : first(0, anime.episodes_aired, anime.episodesAired, anime.airedEpisodes, anime.aired_episodes, next === null ? null : next - 1, upcoming ? 0 : null);
    return {total, aired};
}

function oaDetailEpisodeText({total, aired}) {
    if (aired !== null && total !== null && aired <= total) return `Серий: ${aired}/${total}`;
    if (aired !== null && total === null) return `Вышло серий: ${aired}`;
    return total !== null ? `Серий: ${total}` : '';
}

async function oaFillDetailEpisodes(anime, node) {
    if (!node) return;
    const numbers = oaDetailEpisodeNumbers(anime);
    if (numbers.total !== null && numbers.aired !== null && numbers.aired <= numbers.total) return;
    try {
        const id = getAnimeShikimoriId(anime);
        if (!id) return;
        const response = await API_Shikimori.request(`/animes/${encodeURIComponent(id)}`);
        if (!node.isConnected) return;
        const detail = response?.data ?? response;
        if (!detail || typeof detail !== 'object') return;
        const fresh = oaDetailEpisodeNumbers(detail);
        const text = oaDetailEpisodeText({total:fresh.total ?? numbers.total, aired:fresh.aired ?? numbers.aired});
        if (text) { node.textContent = text; node.hidden = false; }
    } catch (_) { /* Keep the episode count already available on the card. */ }
}

async function openAnimeDetail(id, fromScreen = 'catalog') {
    if (fromScreen !== 'detail') previousScreen = fromScreen;
    if (fromScreen === 'collection' && oaCollection) {
        oaCollection.returnY = window.scrollY;
        oaCollection.returnCard = Array.from(document.getElementById('oa-collection-grid').children)
            .find(card => card.getAttribute('onclick') === `openAnimeDetail('${id}', 'collection')`);
    }
    switchTab('detail');
    if (fromScreen === 'collection' || fromScreen === 'detail') window.scrollTo(0, 0);
    const container = document.getElementById('detail-content');
    container.oaDescriptionObserver?.disconnect();
    container.oaDetailController?.abort();
    const detailController = new AbortController();
    container.oaDetailController = detailController;
    container.oaRecommendationsController?.abort();
    const recommendationsController = new AbortController();
    container.oaRecommendationsController = recommendationsController;
    const request = Symbol('detail');
    container.oaDetailRequest = request;
    container.innerHTML = '<div style="text-align: center; padding: 40px; color: #888;">Загрузка...</div>';
    let userRating = 0, comments = [], ratingLoadError = '';
    try {
        const anime = await API.getDetails(id, detailController.signal);
        if (detailController.signal.aborted || container.oaDetailRequest !== request) return;
        await applyCustomAnimeImagesBatch(anime ? [anime] : []);
        if (detailController.signal.aborted || container.oaDetailRequest !== request) return;
        if (!anime) throw new Error('Anime not found');

        const account = MY_ID;
        if (supabaseClient) {
            try {
                const results = await Promise.all([
                    account ? (async () => {
                        const token = await oaPlayerProgressAccessToken(account);
                        if (!token || MY_ID !== account) throw new Error('Сессия Supabase недоступна');
                        return oaPlayerProgressRequest('my-list-entry', token, {
                            animeId: `shikimori_${getAnimeShikimoriId(anime)}`
                        });
                    })() : null,
                    supabaseClient.from('anime_comments').select('*').eq('anime_id', anime.id).order('created_at', {ascending:false})
                ]);
                if (results[0]?.error) {
                    ratingLoadError = 'Не удалось загрузить сохранённую оценку.';
                    console.warn('Rating read failed:', results[0].error);
                } else {
                    userRating = Number(results[0]?.entry?.rating) || 0;
                }
                if (results[1]?.error) {
                    console.warn('Comments read failed:', results[1].error);
                } else {
                    comments = results[1]?.data || [];
                }
            } catch (error) {
                ratingLoadError = 'Не удалось загрузить сохранённую оценку.';
                console.warn('Detail personal data read failed:', error);
            }
        }
        if (container.oaDetailRequest !== request) return;
        if (account !== MY_ID) {
            if (document.getElementById('screen-detail').classList.contains('active')) void openAnimeDetail(id, 'detail');
            return;
        }
        const title = escapeHTML(anime.title_ru);
        const titleRaw = anime.title_raw && anime.title_raw !== anime.title_ru ? escapeHTML(anime.title_raw) : '';
        const year = /^\d{4}$/.test(anime.year) ? anime.year : '';
        const episodeText = oaDetailEpisodeText(oaDetailEpisodeNumbers(anime));
        const desc = escapeHTML(cleanAnimeDescription(anime.description));
        const score = anime.score && Number(anime.score) > 0 ? Number(anime.score).toFixed(1) : '?';
        const poster = safeUrl(anime.images?.jpg?.image_url) || PLACEHOLDER_POSTER;
        const customBanner = safeUrl(anime.banner_url || anime.banner);
        const banner = customBanner || poster;
        const stats = getStats();
        const favEntry = (stats.favedAnime || []).find(a => a.id === anime.id);
        const isFaved = !!favEntry;

        window._animeCache = window._animeCache || {};
        window._animeCache[anime.id] = anime;

        let nextEpisodeHtml = '';
        if (anime.nextAiringEpisode && anime.nextAiringEpisode.airingAt) {
            const airingAt = anime.nextAiringEpisode.airingAt * 1000;
            const diffMs = airingAt - Date.now();
            let timeText = '';
            if (diffMs > 0) {
                const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
                const diffDays = Math.floor(diffHours / 24);
                const remainingHours = diffHours % 24;
                if (diffDays > 0) timeText = `через ${diffDays} д. ${remainingHours} ч.`;
                else if (diffHours > 0) timeText = `через ${diffHours} ч.`;
                else timeText = `через ${Math.floor(diffMs / (1000 * 60))} мин.`;
            } else timeText = 'уже вышла!';
            const airDate = new Date(airingAt);
            const dateStr = airDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
            const timeStr = airDate.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
            nextEpisodeHtml = `<div style="background: linear-gradient(135deg, rgba(91,91,255,0.15), rgba(74, 74, 255,0.15)); border: 1px solid rgba(91,91,255,0.4); border-radius: 16px; padding: 15px 20px; margin-bottom: 25px; display: flex; align-items: center; justify-content: space-between;"><div><div style="font-size: 12px; color: #a29bfe; text-transform: uppercase; font-weight: 700; letter-spacing: 1px; margin-bottom: 4px;">Следующая серия</div><div style="font-size: 18px; font-weight: 800; color: #fff;">Серия ${anime.nextAiringEpisode.episode}</div><div style="font-size: 13px; color: #ccc; margin-top: 2px;">${dateStr} в ${timeStr}</div></div><div style="background: rgba(91,91,255,0.3); color: #fff; padding: 8px 14px; border-radius: 12px; font-weight: 700; font-size: 14px; display: flex; align-items: center; gap: 6px;"><svg style="width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;"><use href="#oa-clock"></use></svg>${timeText}</div></div>`;
        }

        const frames = selectDetailFrames(anime);
        const screenshotsHtml = frames.map((url, index) => `
            <button type="button" class="oa-detail-frame" onclick="oaOpenDetailLightbox(${index})" aria-label="Открыть кадр ${index + 1} на весь экран">
                <img src="${escapeHTML(url)}" alt="Кадр ${index + 1}" loading="lazy" decoding="async" onerror="this.parentElement.hidden=true">
            </button>`).join('');

        const statusLabel = oaGetDetailStatusLabel(anime);
        const isUpcoming = statusLabel === 'Анонс';
        const detailReminderId = String(anime.id || anime.rawId || anime.shikimoriId || id);
        const detailReminderAlias = String(anime.rawId || anime.shikimoriId || '');
        const detailReminderIds = getUpcomingReminderIds();
        const detailReminderSaved = detailReminderIds.includes(detailReminderId) || (detailReminderAlias && detailReminderIds.includes(detailReminderAlias));
        const detailPremiere = anime.premiereDate || anime.premiere_date || anime.aired_on || anime.airedOn || anime.releaseDate || anime.release_date || anime.aired?.from || '';
        const reminderBtnHtml = isUpcoming
            ? `<button type="button" class="upcoming-reminder oa-detail-reminder${detailReminderSaved ? ' is-saved' : ''}" aria-pressed="${detailReminderSaved}" data-reminder-id="${escapeHTML(detailReminderId)}" data-reminder-alias="${escapeHTML(detailReminderAlias)}" data-title="${title}" data-premiere="${escapeHTML(String(detailPremiere))}" onclick="toggleUpcomingReminder(event, '${escapeHTML(detailReminderId)}')"><svg aria-hidden="true"><use href="#oa-bell"></use></svg><span>${detailReminderSaved ? '✓ Напомнить' : '＋ Напомнить'}</span></button>`
            : '';
        const watchBtnHtml = isUpcoming
            ? `<button class="btn-primary" style="background: #2a2a3e; color: #888; box-shadow: none; cursor: not-allowed; width: auto; padding: 16px 24px;" disabled><svg class="icon-inline" style="stroke:#888;fill:#888;width:20px;height:20px;margin-right:8px;"><use href="#oa-clock"></use></svg> Скоро</button>`
            : `<button class="btn-primary ripple-btn" onclick="startWatching(window._animeCache['${escapeHTML(anime.id)}'])" style="width: auto; padding: 16px 24px; font-size: 16px; display:flex;align-items:center;gap:8px; border-radius: 14px;"><svg class="icon-inline" style="stroke:#fff;fill:#fff;width:20px;height:20px;"><use href="#oa-play"></use></svg> Смотреть</button>`;

        const starsHtml = Array.from({length: 5}, (_, index) => {
            const value = index + 1;
            return `<button type="button" class="oa-detail-star${value <= userRating ? ' is-filled' : ''}"
                data-rating="${value}" aria-label="Оценка ${value} из 5"
                aria-pressed="${value === Number(userRating)}"><span aria-hidden="true">★</span></button>`;
        }).join('');

        const commentUserIds = comments.map(comment => comment.user_id);
        const [commentPremiumIds, commentIdentityData] = await Promise.all([
            oaGetPremiumUserIds(commentUserIds),
            oaLoadCommentIdentityData(commentUserIds)
        ]);
        comments = comments.map(comment => ({
            ...comment,
            is_premium: commentPremiumIds.has(String(comment.user_id || '')),
            identity: commentIdentityData.get(String(comment.user_id || '')) || null
        }));
        const commentsHtml = oaRenderDetailComments(comments,'newest',account);

        container.innerHTML = `
        <div class="fade-in oa-detail-page">
            <div class="oa-detail-backdrop" aria-hidden="true" style="background-image:url('${escapeHTML(poster)}');background-size:cover;background-position:center top;">
                <img src="${escapeHTML(banner)}" ${customBanner ? '' : oaPosterFallbackAttr(anime, banner)} alt="" fetchpriority="high" onerror="${customBanner ? 'this.hidden=true' : 'oaUseNextPoster(this)'}">
            </div>
            <div class="oa-detail-back"><button type="button" onclick="goBackFromDetail()">← Назад</button></div>
            <div class="oa-detail-body">
                <div class="oa-detail-heading">
                    <img class="detail-poster" src="${escapeHTML(poster)}" ${oaPosterFallbackAttr(anime, poster)} alt="" fetchpriority="high" onerror="oaUseNextPoster(this)">
                    <div class="oa-detail-heading-text">
                        <h1 class="detail-title">${title}</h1>
                        ${titleRaw ? `<p class="oa-detail-original">${titleRaw}</p>` : ''}
                        <div class="oa-detail-meta">
                            <span class="oa-detail-score"><svg aria-hidden="true"><use href="#oa-star"></use></svg>${score}</span>
                            ${year ? `<span>${year}</span>` : ''}
                            ${oaAgeBadge(anime)}
                            <span class="oa-detail-episodes" ${episodeText ? '' : 'hidden'}>${episodeText}</span>
                        </div>
                    </div>
                </div>
                <div class="oa-detail-actions">
                    ${watchBtnHtml}
                    ${reminderBtnHtml}
                    <button type="button" class="oa-detail-save${isFaved ? ' is-favorite' : ''}" data-anime-id="${escapeHTML(anime.id)}" onclick="openStatusModal('${escapeHTML(anime.id)}', this)" aria-haspopup="dialog">
                        <svg aria-hidden="true"><use href="#oa-bookmark"></use></svg><span>${isFaved ? 'В избранном' : 'В список'}</span>
                    </button>
                </div>
                <div class="oa-detail-tags">
                    ${(anime.genres || []).map(g => `<span class="oa-detail-genre"><span aria-hidden="true">#</span>${escapeHTML(g)}</span>`).join('')}
                    ${statusLabel ? `<span class="oa-detail-status">${statusLabel}</span>` : ''}
                </div>
                <div class="oa-detail-description">
                    <p id="desc-text" class="oa-description-collapsed">${desc}</p>
                    <button type="button" id="desc-btn" onclick="toggleDescription()" aria-controls="desc-text" aria-expanded="false" hidden>Читать дальше</button>
                </div>
                ${nextEpisodeHtml}
                <section class="oa-detail-section oa-detail-frames-section">
                    <div class="oa-detail-frames-heading">
                        <h3>Кадры из аниме</h3>
                    </div>
                    <div class="oa-detail-frames">
                        <div id="oa-detail-trailer" class="oa-detail-trailer-section" aria-label="Трейлер" hidden>
                            <div class="oa-detail-trailer-content"></div>
                        </div>
                        ${screenshotsHtml}
                    </div>
                </section>
                <section id="oa-detail-info" class="oa-detail-section oa-detail-info-section" aria-labelledby="oa-detail-info-title" hidden>
                    <h3 id="oa-detail-info-title">Информация об аниме</h3>
                    <div class="oa-detail-info-grid"></div>
                </section>
                <section id="oa-detail-characters" class="oa-detail-section" aria-labelledby="oa-detail-characters-title" hidden>
                    <h3 id="oa-detail-characters-title">Персонажи</h3>
                    <div class="oa-detail-character-list"></div>
                </section>
                <section id="oa-detail-related" class="oa-detail-section" aria-labelledby="oa-detail-related-title" hidden>
                    <h3 id="oa-detail-related-title">Связанные аниме</h3>
                    <div class="oa-detail-recommendation-list"></div>
                </section>
                <section id="oa-detail-similar" class="oa-detail-section" aria-labelledby="oa-detail-similar-title" hidden>
                    <h3 id="oa-detail-similar-title">Похожие аниме</h3>
                    <div class="oa-detail-recommendation-list"></div>
                </section>
                <section class="oa-detail-rating">
                    <h3 id="oa-detail-rating-label">Ваша оценка</h3>
                    <div class="oa-detail-rating-summary"><span>Рейтинг Shikimori: <strong>${score}</strong></span><span id="oa-detail-rating-count" ${anime.ratingVotes > 0 ? '' : 'hidden'}>${anime.ratingVotes > 0 ? formatAnimeRatingVotes(anime.ratingVotes) : ''}</span></div>
                    <div class="oa-detail-stars" role="group" aria-labelledby="oa-detail-rating-label">${starsHtml}</div>
                    <p id="oa-detail-rating-value" class="oa-detail-rating-value" aria-live="polite">${userRating ? `Ваша оценка: ${userRating} из 5` : 'Вы ещё не оценивали это аниме'}</p>
                    ${ratingLoadError ? '<p class="oa-detail-rating-error" role="status">Не удалось загрузить сохранённую оценку. Попробуйте обновить карточку.</p>' : ''}
                </section>
                <section class="oa-detail-section oa-detail-comments-section">
                    <div class="oa-detail-comments-heading"><h3>Комментарии</h3></div>
                    ${account ? `<form class="oa-comment-form">
                        <input type="text" id="comment-input" aria-label="Написать отзыв" aria-describedby="oa-comment-censor-note" placeholder="Написать отзыв…" maxlength="500" required>
                        <button type="submit" class="ripple-btn" aria-label="Отправить отзыв" disabled>→</button>
                    </form><p id="oa-comment-censor-note" class="oa-comment-censor-note">Нецензурные слова автоматически заменяются на ***.</p>` : `<button type="button" class="oa-guest-comment" onclick="oaRequireAccount()">Написать комментарий</button>`}
                    <div id="oa-detail-comments-list" aria-live="polite">${commentsHtml}</div>
                </section>
                <div id="oa-detail-lightbox" class="oa-detail-lightbox" role="dialog" aria-modal="true" aria-label="Просмотр кадров" hidden>
                    <button type="button" class="oa-detail-lightbox-close" data-gallery-close onclick="oaCloseDetailLightbox()" aria-label="Закрыть">×</button>
                    <button type="button" class="oa-detail-lightbox-arrow is-prev" data-gallery-prev onclick="oaStepDetailLightbox(-1)" aria-label="Предыдущий кадр">‹</button>
                    <img alt="" draggable="false">
                    <button type="button" class="oa-detail-lightbox-arrow is-next" data-gallery-next onclick="oaStepDetailLightbox(1)" aria-label="Следующий кадр">›</button>
                    <span class="oa-detail-lightbox-count" data-gallery-count></span>
                </div>
            </div>
        </div>`;

        const description = container.querySelector('#desc-text');
        const expand = container.querySelector('#desc-btn');
        const updateExpand = () => {
            if (description.clientHeight && description.classList.contains('oa-description-collapsed')) {
                expand.hidden = description.scrollHeight <= description.clientHeight;
            }
        };
        requestAnimationFrame(updateExpand);
        if (typeof ResizeObserver !== 'undefined') {
            const descriptionObserver = new ResizeObserver(updateExpand);
            descriptionObserver.observe(description);
            container.oaDescriptionObserver = descriptionObserver;
        }
        void oaFillDetailEpisodes(anime, container.querySelector('.oa-detail-episodes'));
        void oaLoadDetailMetadata(anime,container,request,detailController.signal)
            .catch(error => { if (error?.name !== 'AbortError') console.warn('Detail metadata unavailable:',error); });
        void oaLoadDetailTrailer(anime,container,request,detailController.signal);
        void oaLoadDetailRecommendations(anime, container, request, recommendationsController)
            .catch(error => console.warn('Detail recommendations unavailable:', error));
        void loadDetailRatingVotes(anime,container.querySelector('#oa-detail-rating-count'));

        const commentList = container.querySelector('#oa-detail-comments-list');
        commentList?.addEventListener('click',event => {
            const button = event.target.closest('[data-delete-comment]');
            if (button) {
                event.stopPropagation();
                void oaDeleteAnimeComment(button);
                return;
            }
            const card = event.target.closest('[data-comment-user-id]');
            if (card) openUserFromComments(card.dataset.commentUserId);
        });
        commentList?.addEventListener('keydown',event => {
            if (event.target.matches('[data-comment-user-id]') && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                openUserFromComments(event.target.dataset.commentUserId);
            }
        });
        const lightbox = container.querySelector('#oa-detail-lightbox');
        let galleryPointerStart = null;
        lightbox?.querySelector('img')?.addEventListener('pointerdown',event => { galleryPointerStart = event.clientX; });
        lightbox?.querySelector('img')?.addEventListener('pointerup',event => {
            if (galleryPointerStart === null) return;
            const delta = event.clientX - galleryPointerStart;
            galleryPointerStart = null;
            if (Math.abs(delta) > 45) oaStepDetailLightbox(delta > 0 ? -1 : 1);
        });

        const stars = [...container.querySelectorAll('.oa-detail-star')];
        for (const star of stars) star.addEventListener('click', async () => {
            const value = Number(star.dataset.rating);
            stars.forEach(button => { button.disabled = true; });
            try {
                if (await rateAnime(anime.id, value)) {
                    stars.forEach(button => {
                        const rating = Number(button.dataset.rating);
                        button.classList.toggle('is-filled', rating <= value);
                        button.setAttribute('aria-pressed', String(rating === value));
                    });
                    const valueLabel = container.querySelector('#oa-detail-rating-value');
                    if (valueLabel) valueLabel.textContent = `Ваша оценка: ${value} из 5`;
                }
            } finally {
                stars.forEach(button => { button.disabled = false; });
            }
        });
        const form = container.querySelector('.oa-comment-form');
        if (!form) return;
        const input = form.querySelector('input');
        const send = form.querySelector('button');
        let sending = false;
        const updateSend = () => { send.disabled = sending || !input.value.trim(); };
        input.addEventListener('input', updateSend);
        form.addEventListener('submit', async event => {
            event.preventDefault();
            if (send.disabled) return;
            sending = true;
            updateSend();
            try { await sendComment(anime.id, input); }
            finally { sending = false; updateSend(); }
        });
        updateSend();
    } catch (e) {
        if (detailController.signal.aborted || e?.name === 'AbortError' || container.oaDetailRequest !== request) return;
        console.error('CRITICAL DETAIL ERROR:', e);
        const retryFrom = fromScreen === 'detail' ? previousScreen : fromScreen;
        const errorMessage = String(e?.message || 'Неизвестная ошибка');
        container.innerHTML = `
            <section class="oa-detail-error" role="alert" aria-live="polite">
                <div class="oa-detail-error-art" aria-hidden="true">
                    <span class="oa-detail-error-orbit oa-detail-error-orbit-one"></span>
                    <span class="oa-detail-error-orbit oa-detail-error-orbit-two"></span>
                    <span class="oa-detail-error-core">!</span>
                    <span class="oa-detail-error-spark oa-detail-error-spark-one">✦</span>
                    <span class="oa-detail-error-spark oa-detail-error-spark-two">✧</span>
                </div>
                <p class="oa-detail-error-eyebrow">ONIKAANIME · DETAIL</p>
                <h2>Не удалось открыть аниме</h2>
                <p class="oa-detail-error-description">Похоже, сервер сейчас не отвечает. Можно попробовать загрузить страницу ещё раз.</p>
                <div class="oa-detail-error-code">${escapeHTML(errorMessage)}</div>
                <div class="oa-detail-error-actions">
                    <button type="button" class="oa-detail-error-retry">↻ Повторить</button>
                    <button type="button" class="oa-detail-error-back">← Назад</button>
                </div>
            </section>`;
        container.querySelector('.oa-detail-error-retry')?.addEventListener('click', event => {
            const button = event.currentTarget;
            if (button.disabled) return;
            button.disabled = true;
            button.classList.add('is-retrying');
            button.textContent = 'Загружаем…';
            openAnimeDetail(id, retryFrom || 'catalog');
        });
        container.querySelector('.oa-detail-error-back')?.addEventListener('click', goBackFromDetail);
    }
}

async function rateAnime(animeId, rating) {
    if (!oaRequireAccount() || !supabaseClient) return false;
    const normalizedAnimeId = String(animeId ?? '').trim().match(/^(?:shikimori_)?([1-9]\d{0,14})$/)?.[1] || '';
    if (!/^[1-9]\d{0,14}$/.test(normalizedAnimeId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
        showToast('Некорректная оценка');
        return false;
    }
    const account = MY_ID;
    const storedAnimeId = `shikimori_${normalizedAnimeId}`;
    try {
        const token = await oaPlayerProgressAccessToken(account);
        if (MY_ID !== account) return false;
        if (!token) throw new Error('Сессия Supabase недоступна');
        const result = await oaPlayerProgressRequest('my-list-rating', token, {
            animeId: storedAnimeId,
            rating
        });
        if (MY_ID !== account) return false;
        if (result?.ok !== true || result.rating !== rating) {
            throw new Error('Изменение оценки не подтверждено сервером');
        }
        showToast(`Оценка ${rating}`);
        return true;
    } catch (error) {
        console.error('Rating save failed:', error);
        const code = String(error?.code || error?.status || '').slice(0, 24);
        const reason = code === '42501' ? 'Нет разрешения на запись' :
            code === '23505' ? 'Запись оценки уже существует' :
            code === '23514' ? 'Оценка не проходит проверку базы' :
            code === '401' || code === '403' ? 'Сессия или доступ отклонены' :
            code ? `Ошибка базы/API (${code})` : 'Проверьте подключение и повторите попытку';
        showToast(`Не удалось сохранить оценку. ${reason}`);
        return false;
    }
}

async function sendComment(animeId, input) {
    if (!oaRequireAccount() || !supabaseClient) return;
    const text = input.value.trim();
    if (!text) return;
    if (text.length > 500) { showToast('Слишком длинный текст (макс. 500)'); return; }
    try {
        const filtered = oaCensorCommentText(text);
        const { error } = await supabaseClient.from('anime_comments').insert({
            anime_id: animeId, user_id: MY_ID, text: filtered.text
        });
        if (error) throw error;
        if (input.value.trim() === text) input.value = '';
        showToast(filtered.censored ? 'Нецензурные слова заменены на ***' : 'Отправлено!');
        if (input.isConnected && document.getElementById('screen-detail').classList.contains('active')) {
            openAnimeDetail(animeId, previousScreen);
        }
    } catch (error) {
        console.error(error);
        showToast('Не удалось отправить отзыв');
    }
}

const statusModal = document.getElementById('statusModal');
const statusSheet = statusModal.querySelector('.oa-status-sheet');
const statusClose = statusModal.querySelector('.modal-close');
const statusOptions = [...statusModal.querySelectorAll('[data-status]')];
const statusRemove = statusModal.querySelector('.oa-status-remove');
const statusMessage = statusModal.querySelector('.oa-status-message');
const statusRetry = statusModal.querySelector('.oa-status-retry');
const statusHandle = statusModal.querySelector('.oa-status-handle');
let statusSession = null;
let statusSaving = false;
let statusDrag = null;

function renderStatusSheet(session, message = '', retry = false) {
    const enabled = session.ready && !statusSaving;
    for (const button of statusOptions) {
        button.disabled = !enabled;
        button.setAttribute('aria-pressed', String(button.dataset.status === session.entry?.status));
    }
    statusRemove.hidden = !session.entry?.status;
    statusRemove.disabled = !enabled || statusRemove.hidden;
    statusMessage.textContent = message;
    statusRetry.hidden = !retry;
}

async function loadStatusSheet(session) {
    if (!supabaseClient || !MY_ID) {
        renderStatusSheet(session, 'Войдите, чтобы добавить аниме в список.');
        return;
    }
    session.ready = false;
    renderStatusSheet(session, 'Загружаем статус…');
    try {
        const { data, error } = await supabaseClient.from('user_lists').select('id, status')
            .eq('user_id', session.userId).eq('anime_id', session.id).maybeSingle();
        if (error) throw error;
        if (statusSession !== session) return;
        session.entry = data;
        session.ready = true;
        renderStatusSheet(session);
    } catch (error) {
        console.error(error);
        if (statusSession === session) renderStatusSheet(session, 'Не удалось загрузить статус.', true);
    }
}

function openStatusModal(id, trigger = document.activeElement) {
    if (!oaRequireAccount()) return;
    if (statusSaving || statusSession) return;
    const anime = window._animeCache?.[id];
    const cardTitle = trigger?.querySelector('.catalog-card-title')?.textContent?.trim();
    document.getElementById('status-anime-title').textContent = anime?.title_ru || anime?.title || cardTitle || 'Аниме';
    const session = { id: String(id), userId: MY_ID, trigger, anime, entry: null, ready: false };
    statusSession = session;
    statusModal.classList.add('active');
    statusClose.focus({ preventScroll: true });
    loadStatusSheet(session);
}

function resetStatusDrag() {
    statusDrag = null;
    statusSheet.classList.remove('is-dragging');
    statusSheet.style.removeProperty('transform');
}

function closeStatusSheet() {
    if (!statusSession) return;
    const { trigger } = statusSession;
    statusSession = null;
    statusModal.classList.remove('active');
    resetStatusDrag();
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
}

async function setAnimeStatus(status) {
    const session = statusSession;
    if (!session?.ready || statusSaving || session.userId !== MY_ID) return;
    const { id, userId, entry, anime } = session;
    if (status === entry?.status) { closeStatusSheet(); return; }
    if (!status && !entry?.status) return;
    statusSaving = true;
    renderStatusSheet(session, 'Сохраняем…');
    statusClose.focus({ preventScroll: true });
    try {
        const list = supabaseClient.from('user_lists');
        let result;
        if (!status) {
            result = await list.delete().eq('id', entry.id).eq('user_id', userId).select('id').maybeSingle();
        } else if (entry) {
            result = await list.update({ status }).eq('id', entry.id).eq('user_id', userId).select('id').maybeSingle();
        } else {
            result = await list.insert({ user_id: userId, anime_id: id, status }).select('id').maybeSingle();
        }
        if (result.error) throw result.error;
        if (!result.data?.id) throw new Error('Изменение не подтверждено базой данных');
    } catch (error) {
        console.error(error);
        statusSaving = false;
        if (statusSession === session) renderStatusSheet(session, 'Не удалось сохранить. Попробуйте ещё раз.');
        else showToast('Не удалось сохранить статус');
        return;
    }
    statusSaving = false;
    if (MY_ID !== userId) return;
    if (statusSession === session) closeStatusSheet();
    showToast(status ? 'Статус обновлён' : 'Удалено из списка');
    try {
        const stats = getStats();
        stats.favedAnime = (stats.favedAnime || []).filter(item => String(item.id) !== id);
        if (status === 'favorite' && anime) stats.favedAnime.push({ ...anime });
        saveStats(stats);
        const saveButton = document.querySelector('.oa-detail-save');
        if (saveButton?.dataset.animeId === id) {
            saveButton.classList.toggle('is-favorite', status === 'favorite');
            saveButton.querySelector('span').textContent = status === 'favorite' ? 'В избранном' : 'В список';
        }
        if (document.getElementById('screen-my').classList.contains('active')) renderMyList();
        if (document.getElementById('screen-profile').classList.contains('active')) {
            loadProfileStats();
            loadGenreChart(userId, false);
        }
    } catch (error) {
        console.error(error);
    }
}

for (const button of statusOptions) button.addEventListener('click', () => setAnimeStatus(button.dataset.status));
statusRemove.addEventListener('click', () => setAnimeStatus(''));
statusRetry.addEventListener('click', () => {
    statusClose.focus({ preventScroll: true });
    if (statusSession) loadStatusSheet(statusSession);
});
statusClose.addEventListener('click', closeStatusSheet);
statusModal.addEventListener('click', event => {
    if (event.target === statusModal) closeStatusSheet();
});
document.addEventListener('keydown', event => {
    if (!statusSession) return;
    if (event.key === 'Escape') {
        event.preventDefault();
        closeStatusSheet();
    } else if (event.key === 'Tab') {
        const buttons = [...statusSheet.querySelectorAll('button:not([hidden]):not(:disabled)')];
        const index = buttons.indexOf(document.activeElement);
        if (index < 0 || (event.shiftKey ? index === 0 : index === buttons.length - 1)) {
            event.preventDefault();
            buttons[event.shiftKey ? buttons.length - 1 : 0].focus();
        }
    }
}, true);

statusHandle.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    statusHandle.setPointerCapture(event.pointerId);
    statusDrag = { pointerId: event.pointerId, y: event.clientY };
    statusSheet.classList.add('is-dragging');
});
statusHandle.addEventListener('pointermove', event => {
    if (statusDrag?.pointerId !== event.pointerId) return;
    statusSheet.style.transform = `translateY(${Math.max(0, event.clientY - statusDrag.y)}px)`;
});
statusHandle.addEventListener('pointerup', event => {
    if (statusDrag?.pointerId !== event.pointerId) return;
    if (event.clientY - statusDrag.y >= 64) closeStatusSheet();
    else resetStatusDrag();
});
statusHandle.addEventListener('lostpointercapture', event => {
    if (statusDrag?.pointerId === event.pointerId) resetStatusDrag();
});

function toggleDescription() {
    const d = document.getElementById('desc-text');
    const b = document.getElementById('desc-btn');
    const expanded = !d.classList.toggle('oa-description-collapsed');
    b.setAttribute('aria-expanded', String(expanded));
    b.textContent = expanded ? 'Свернуть' : 'Читать дальше';
}

async function openRandomAnime() {
    showToast('Ищем...');
    try {
        API._cache.delete('r_1');
        const items = await API.getRandom(1);
        if (items && items.length > 0) openAnimeDetail(items[0].id, 'catalog');
    } catch (e) { console.error(e); }
}

// ==========================================
// 11. МОЁ
// ==========================================
let oaMyListRows = [];
let oaMyListAnime = [];
let oaMyListSortMode = 'recent';
let oaMyListSearchText = '';

document.getElementById('oa-my-search')?.addEventListener('input', event => { oaMyListSearchText = event.target.value || ''; renderMyListView(); });

function filterMyList(type, btn) {
    currentMyListFilter = type;
    document.querySelectorAll('#my-list-tabs .my-list-tab').forEach(el => {
        const active = el === btn;
        el.classList.toggle('active', active);
        el.setAttribute('aria-selected', String(active));
    });
    renderMyListView();
}

function updateMyListStats(rows) {
    const counts = { all: rows.length, watching: 0, planned: 0, completed: 0 };
    rows.forEach(row => { if (Object.hasOwn(counts, row.status)) counts[row.status]++; });
    [['oa-my-total','all'],['oa-my-watching','watching'],['oa-my-planned','planned'],['oa-my-completed','completed']].forEach(([id,key]) => {
        const el = document.getElementById(id); if (el) el.textContent = String(counts[key]);
    });
}

function getMyAnimeProgress(anime) {
    const id = String(anime.id ?? '');
    const shikiId = String(anime.rawId ?? getAnimeShikimoriId(anime) ?? '');
    return Object.values(oaProgress()).filter(row => row && !row.done &&
        (String(row.animeId ?? '') === id || (shikiId && String(row.shikimoriId ?? '') === shikiId)))
        .sort((a,b) => Number(b.updated || 0) - Number(a.updated || 0))[0] || null;
}

function renderMyListView() {
    const grid = document.getElementById('my-grid');
    if (!grid) return;
    const rows = oaMyListAnime.filter(anime => {
        const statusRow = oaMyListRows.find(row => String(row.anime_id) === String(anime.id));
        const statusMatch = currentMyListFilter === 'all' || statusRow?.status === currentMyListFilter;
        const query = oaMyListSearchText.trim().toLocaleLowerCase('ru');
        const titleMatch = !query || String(anime.title_ru || anime.title || '').toLocaleLowerCase('ru').includes(query);
        return statusMatch && titleMatch;
    });
    rows.sort((a,b) => {
        if (oaMyListSortMode === 'rating') return Number(b.score || 0) - Number(a.score || 0);
        if (oaMyListSortMode === 'title') return String(a.title_ru || '').localeCompare(String(b.title_ru || ''),'ru');
        const aRow = oaMyListRows.find(row => String(row.anime_id) === String(a.id));
        const bRow = oaMyListRows.find(row => String(row.anime_id) === String(b.id));
        return Number(bRow?.created_at ? Date.parse(bRow.created_at) : bRow?.id || 0) -
            Number(aRow?.created_at ? Date.parse(aRow.created_at) : aRow?.id || 0);
    });
    grid.replaceChildren();
    const empty = document.getElementById('oa-my-empty');
    if (empty) empty.style.display = rows.length ? 'none' : 'block';
    if (!rows.length) {
        grid.innerHTML = '<div class="oa-my-empty-filter">Ничего не найдено. Попробуй изменить поиск или вкладку.</div>';
    } else rows.forEach(anime => renderMyListCard(anime, grid));
}

async function renderMyList() {
    const grid = document.getElementById('my-grid');
    if (!grid) return;
    const renderVersion = (grid.oaRenderVersion || 0) + 1;
    grid.oaRenderVersion = renderVersion;
    const account = MY_ID;
    grid.innerHTML = Skeletons.cards(6);
    if (!supabaseClient || !account) {
        grid.innerHTML = '<div class="loading-text">Войдите, чтобы увидеть список</div>';
        return;
    }
    const isCurrent = () => grid.oaRenderVersion === renderVersion && MY_ID === account;
    try {
        const { data: list, error } = await supabaseClient.from('user_lists').select('*').eq('user_id', account);
        if (!isCurrent()) return;
        if (error) throw error;
        oaMyListRows = Array.isArray(list) ? list : [];
        updateMyListStats(oaMyListRows);
        const animeIds = oaMyListRows.map(row => getAnimeShikimoriId({ id: row.anime_id }));
        const cacheMap = await getCachedAnimeBatch(animeIds, true);
        if (!isCurrent()) return;
        const ordered = [], stillMissing = [];
        oaMyListRows.forEach(row => {
            const rawId = getAnimeShikimoriId({ id: row.anime_id });
            const cached = cacheMap.get(rawId);
            if (cached && (oaShikiHasHentai(cached) || (cached.kind && !oaShikiListed(cached)))) return;
            if (cached?.title_ru && cached.image_url && cached.kind && cached.contentRating) {
                ordered.push({
                    id: row.anime_id, rawId: Number(rawId), title_ru: cached.title_ru, title_raw: cached.title_raw, title: cached.title_ru,
                    year: cached.year, episodes: cached.episodes, images: { jpg: { image_url: cached.image_url } },
                    posterCandidates: cached.posterCandidates, description: cached.description, genres: cached.genres || [],
                    score: cached.score, status: cached.status, kind: cached.kind, contentRating: cached.contentRating
                });
            } else stillMissing.push(row.anime_id);
        });
        if (stillMissing.length) {
            const fetched = await processWithLimit(stillMissing, 4, async id => { try { return await API.getDetails(id); } catch { return null; } });
            if (!isCurrent()) return;
            fetched.filter(Boolean).forEach(anime => ordered.push(anime));
        }
        if (!isCurrent()) return;
        oaMyListAnime = ordered;
        renderMyContinue();
        renderMyListView();
    } catch (error) {
        if (!isCurrent()) return;
        console.error(error);
        grid.innerHTML = '<div class="loading-text" style="color:#ff8888;">Не удалось загрузить коллекцию</div>';
    }
}

function renderMyContinue() {
    const section = document.getElementById('oa-my-continue-section');
    const grid = document.getElementById('oa-my-continue-grid');
    if (!section || !grid) return;
    const active = oaMyListAnime.map(anime => ({ anime, progress: getMyAnimeProgress(anime) }))
        .filter(item => item.progress && Number(item.progress.duration) > 0)
        .sort((a,b) => Number(b.progress.updated || 0) - Number(a.progress.updated || 0)).slice(0,8);
    grid.replaceChildren();
    section.hidden = active.length === 0;
    active.forEach(item => renderMyListCard(item.anime, grid));
}

function renderMyListCard(anime, grid, fromScreen = 'my') {
    const title = escapeHTML(anime.title_ru || anime.title || 'Без названия');
    let img = safeUrl(anime.images?.jpg?.image_url);
    if (!img) img = PLACEHOLDER_POSTER;
    const score = anime.score && Number(anime.score) > 0 ? Number(anime.score).toFixed(1) : '?';
    const progress = getMyAnimeProgress(anime);
    const percent = progress && Number(progress.duration) > 0 ? Math.max(0,Math.min(100,Number(progress.position)/Number(progress.duration)*100)) : 0;
    const status = oaMyListRows.find(row => String(row.anime_id) === String(anime.id))?.status || '';
    const statusNames = {watching:'Смотрю',planned:'В планах',completed:'Просмотрено',favorite:'Любимое',dropped:'Заброшено'};
    const progressHtml = progress ? '<span class="oa-my-episode">Серия '+escapeHTML(progress.ordinal || '?')+'</span><span class="oa-my-progress"><i style="width:'+percent+'%"></i></span>' : '';
    const statusHtml = status && statusNames[status] ? '<span class="oa-my-status">'+statusNames[status]+'</span>' : '';
    const captionHtml = '<div class="oa-my-card-caption">'+statusHtml+'<div class="catalog-card-title">'+title+'</div></div>';
    let nextEpHtml = '';
    if (anime.nextAiringEpisode?.airingAt) {
        const diffMs = anime.nextAiringEpisode.airingAt * 1000 - Date.now();
        if (diffMs > 0) {
            const days = Math.floor(diffMs / 86400000), hours = Math.floor((diffMs / 3600000) % 24);
            const timeText = days > 0 ? 'через '+days+' д.' : 'через '+hours+' ч.';
            nextEpHtml = '<div style="position:absolute;top:8px;left:8px;background:rgba(91,91,255,.9);padding:3px 6px;border-radius:6px;font-size:9px;color:#fff;font-weight:bold;">'+timeText+'</div>';
        }
    }
    grid.insertAdjacentHTML('beforeend','<div class="catalog-card fade-in" onclick="openAnimeDetail(\''+escapeHTML(anime.id)+'\', \''+fromScreen+'\')" oncontextmenu="event.preventDefault();openStatusModal(\''+escapeHTML(anime.id)+'\',this);return false;"><img class="catalog-card-img" src="'+escapeHTML(img)+'" '+oaPosterFallbackAttr(anime,img)+' loading="lazy" decoding="async" onerror="oaUseNextPoster(this)">'+nextEpHtml+'<div style="position:absolute;top:8px;right:8px;background:rgba(0,0,0,.7);padding:2px 6px;border-radius:6px;font-size:10px;color:#ffd700;font-weight:bold;display:flex;align-items:center;gap:2px;"><svg class="icon-star" style="width:10px;height:10px;"><use href="#oa-star"></use></svg> '+score+'</div>'+oaAgeBadge(anime,nextEpHtml?'under-score':'top-left')+progressHtml+captionHtml+'</div>');
}

function renderHistoryMessage(grid, title, description = '', retry = false) {
    grid.insertAdjacentHTML('beforeend', `<div class="oa-history-message" role="status">
        ${retry ? '<span class="oa-history-message-icon" aria-hidden="true">↻</span>' : ''}
        <strong>${escapeHTML(title)}</strong>
        ${description ? `<p>${escapeHTML(description)}</p>` : ''}
        ${retry ? '<button type="button" class="oa-history-retry">Повторить</button>' : ''}
    </div>`);
    grid.querySelector('.oa-history-retry')?.addEventListener('click', () => renderWatchHistory(true));
}

async function renderWatchHistory(fromRetry = false) {
    const grid = document.getElementById('history-grid');
    if (!grid) return;
    const request = Symbol('history');
    grid.oaHistoryRequest = request;
    grid.removeAttribute('aria-busy');
    grid.replaceChildren();
    if (!MY_ID) {
        renderHistoryMessage(grid, 'Войдите, чтобы увидеть список просмотренного');
        return;
    }
    grid.setAttribute('aria-busy', 'true');
    renderHistoryMessage(grid, 'Загружаем список просмотренного…');
    if (fromRetry) grid.focus({preventScroll:true});
    try {
        if (!supabaseClient) throw new Error('History service unavailable');
        const { data: list, error } = await supabaseClient.from('user_lists')
            .select('anime_id, created_at').eq('user_id', MY_ID).eq('status', 'completed')
            .order('created_at', { ascending: false });
        if (grid.oaHistoryRequest !== request) return;
        oaDebug('lists_history_query',{rows:Array.isArray(list)?list.length:null,error:error?.message,code:error?.code});
        if (error) throw error;
        if (!list?.length) {
            grid.replaceChildren();
            renderHistoryMessage(grid, 'В списке пока пусто', 'Здесь появятся тайтлы со статусом «Просмотрено».');
            return;
        }

        const entries = list.map(row => String(row.anime_id ?? '').replace(/^shikimori_/i, ''));
        const ids = [...new Set(entries.filter(id => /^\d+$/.test(id) && Number.isSafeInteger(Number(id)) && Number(id) > 0).map(id => String(Number(id))))];
        const cache = await getCachedAnimeBatch(ids, true);
        if (grid.oaHistoryRequest !== request) return;
        const ordered = await processWithLimit(ids, 4, async id => {
            const cached = cache.get(id);
            if (cached && (oaShikiHasHentai(cached) || (cached.kind && !oaShikiListed(cached)))) return null;
            if (cached?.title_ru && cached.kind && cached.contentRating) {
                return { id: `shikimori_${id}`, title_ru: cached.title_ru,
                    images: {jpg: {image_url: cached.image_url}}, posterCandidates: cached.posterCandidates, score: cached.score, contentRating: cached.contentRating };
            }
            return API.getDetails(`shikimori_${id}`);
        });
        if (grid.oaHistoryRequest !== request) return;
        grid.replaceChildren();
        const loaded = ordered.filter(Boolean);
        loaded.forEach(anime => {
            const before = grid.children.length;
            renderMyListCard(anime, grid, 'history');
            const card = grid.children[before];
            if (card) {
                const source = list.find(item => String(item.anime_id).replace(/^shikimori_/i,'') === String(anime.id).replace(/^shikimori_/i,''));
                card.dataset.animeId = String(anime.id);
                card.dataset.historyCreatedAt = String(source?.created_at ? new Date(source.created_at).getTime() : 0);
            }
        });
        if (!loaded.length) throw new Error('No catalog details for history entries');
        renderOaHistoryDashboard();
        if (loaded.length < ids.length) {
            renderHistoryMessage(grid, 'Загрузилась только часть списка', 'Повторите загрузку, чтобы попробовать получить остальные тайтлы.', true);
        }
    } catch (error) {
        oaDebug('lists_history_failed',{name:error?.name,message:error?.message,code:error?.code,status:error?.status});
        if (grid.oaHistoryRequest !== request) return;
        console.error(error);
        grid.replaceChildren();
        renderHistoryMessage(grid, 'Не удалось загрузить список просмотренного', 'Проверьте подключение и попробуйте ещё раз.', true);
    } finally {
        if (grid.oaHistoryRequest === request) grid.removeAttribute('aria-busy');
    }
}

// ==========================================
// 12. ГЛАВНАЯ
// ==========================================
async function loadUpcomingAnime(limit = 6) { void limit; return loadOaReleaseCalendar(); }

function oaToggleCommunity() {
    const card = document.querySelector('#section-socials .oa-community-extra');
    const button = document.getElementById('oa-community-more');
    if (!card || !button) return;
    const expanded = card.hidden;
    card.hidden = !expanded;
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? 'Свернуть' : 'Ещё ›';
}

function oaToggleLeaderboard() {
    const list = document.getElementById('top-users-list');
    const button = document.getElementById('oa-leaderboard-more');
    if (!list || !button) return;
    const expanded = list.classList.toggle('is-expanded');
    button.setAttribute('aria-expanded', String(expanded));
    button.textContent = expanded ? 'Свернуть' : 'Ещё ›';
}

function oaScrollToLeaderboardMe() {
    const row = [...(document.getElementById('top-users-list')?.children || [])]
        .find(node => String(node.dataset.userId || '') === String(MY_ID || ''));
    if (!row) { showToast('Не удалось найти вашу строку в рейтинге'); return; }
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.add('oa-rank-focus');
    setTimeout(() => row.classList.remove('oa-rank-focus'), 2200);
}

async function loadTopUsers() {
    const container = document.getElementById('top-users-list');
    const section = document.getElementById('section-top-users');
    const selfContainer = document.getElementById('top-users-self');
    if (!container || !section || !supabaseClient) return;
    try {
        // Загружаем пользователей страницами, чтобы позиция текущего игрока
        // считалась по всему доступному публичному рейтингу, а не только по топ-20.
        const fields = 'id,name,avatar_url,xp,unlocked_achievements,minutes_watched,days_streak,active_title,active_badge';
        const allUsers = [];
        const pageSize = 1000;
        for (let from = 0; ; from += pageSize) {
            const { data, error } = await supabaseClient.from('users').select(fields)
                .order('xp', { ascending: false }).range(from, from + pageSize - 1);
            if (error) throw error;
            const page = data || [];
            allUsers.push(...page);
            if (page.length < pageSize) break;
        }
        if (!allUsers.length) return;

        const scoreOf = user => (Number(user.xp) || 0)
            + ((Array.isArray(user.unlocked_achievements) ? user.unlocked_achievements.length : 0) * 1000)
            + ((Number(user.minutes_watched) || 0) / 60);
        const rankedUsers = allUsers.sort((a, b) => scoreOf(b) - scoreOf(a));
        const visibleUsers = rankedUsers.slice(0, 10);
        const meIndex = MY_ID ? rankedUsers.findIndex(user => String(user.id) === String(MY_ID)) : -1;
        const me = meIndex >= 0 ? rankedUsers[meIndex] : null;
        const displayUsers = [...visibleUsers];
        if (me && !displayUsers.some(user => String(user.id) === String(me.id))) displayUsers.push(me);
        const detailUsers = [...displayUsers];

        const titleIds = [...new Set(detailUsers.map(user => user.active_title).filter(Boolean).map(String))];
        const badgeIds = [...new Set(detailUsers.map(user => user.active_badge).filter(Boolean).map(String))];
        const [titlesRes, badgesRes] = await Promise.all([
            titleIds.length ? supabaseClient.from('titles').select('*').in('id', titleIds) : Promise.resolve({ data: [] }),
            badgeIds.length ? supabaseClient.from('badges').select('*').in('id', badgeIds) : Promise.resolve({ data: [] })
        ]);
        const titlesMap = new Map((titlesRes.data || []).map(item => [String(item.id), item]));
        const badgesMap = new Map((badgesRes.data || []).map(item => [String(item.id), item]));

        const renderUserDetails = user => {
            const xp = Math.max(0, Number(user.xp) || 0);
            const {level, progress:currentXp} = oaLevel(xp);
            const progress = Math.min(currentXp, 100);
            const achievements = Array.isArray(user.unlocked_achievements) ? user.unlocked_achievements.length : 0;
            const title = user.active_title ? titlesMap.get(String(user.active_title)) : null;
            const badge = user.active_badge ? badgesMap.get(String(user.active_badge)) : null;
            const badgeUrl = badge ? safeUrl(badge.image_url) : '';
            const badgeHtml = badgeUrl
                ? `<img src="${escapeHTML(badgeUrl)}" alt="Значок ${escapeHTML(badge.name || '')}" title="${escapeHTML(badge.name || 'Значок')}" style="width:18px;height:18px;object-fit:contain;flex-shrink:0;display:inline-block;vertical-align:middle;background:transparent;padding:0;border:0;border-radius:0;">`
                : '';
            const titleColor = title && /^#[0-9a-f]{3,8}$/i.test(String(title.color || '')) ? title.color : '#b5b5fd';
            const titleChip = title
                ? `<span class="oa-leader-title" style="--oa-leader-title-color:${escapeHTML(titleColor)}">${escapeHTML(title.name || 'Титул')}</span>`
                : '';
            const streak = Math.max(0, Number(user.days_streak) || 0);
            return `<div class="oa-leader-details">
                <div class="oa-leader-stats">
                    <span class="oa-leader-level">Ур. ${level}</span>
                    <span>${level === 999 ? 'Макс. уровень' : `${currentXp} / 100 XP`}</span>
                </div>
                <div class="oa-leader-progress" aria-label="Прогресс до следующего уровня">
                    <div style="width:${progress}%;"></div>
                </div>
                <div class="oa-leader-metrics">
                    <span>🏆 ${achievements} ${achievements === 1 ? 'достижение' : 'достижений'}</span>
                    <span>🔥 ${streak} дн.</span>
                </div>
            </div>`;
        };

        container.innerHTML = displayUsers.map(user => {
            const rank = rankedUsers.findIndex(entry => String(entry.id) === String(user.id)) + 1;
            const isSelf = String(user.id) === String(MY_ID);
            const avatarUrl = user.avatar_url ? safeUrl(user.avatar_url) : '';
            const nameChar = user.name && user.name[0] ? escapeHTML(user.name[0].toUpperCase()) : '?';
            const avatarHtml = avatarUrl ? `<img src="${escapeHTML(avatarUrl)}" alt="" style="width:100%;height:100%;object-fit:cover;">` : nameChar;
            const rankHtml = `<span class="oa-leader-rank" aria-label="Место ${rank}">${rank === 1 ? '<span aria-hidden="true">♛</span>' : ''}<strong>#${rank}</strong></span>`;
            const title = user.active_title ? titlesMap.get(String(user.active_title)) : null;
            const badge = user.active_badge ? badgesMap.get(String(user.active_badge)) : null;
            const badgeUrl = badge ? safeUrl(badge.image_url) : '';
            const badgeHtml = badgeUrl
                ? `<img class="oa-leader-badge" src="${escapeHTML(badgeUrl)}" alt="" title="${escapeHTML(badge.name || 'Значок')}" loading="lazy">`
                : '';
            const titleColor = title && /^#[0-9a-f]{3,8}$/i.test(String(title.color || '')) ? title.color : '#b5b5fd';
            const titleChip = title
                ? `<span class="oa-leader-title" style="--oa-leader-title-color:${escapeHTML(titleColor)}">${escapeHTML(title.name || 'Титул')}</span>`
                : '';
            return `<div data-user-id="${escapeHTML(String(user.id))}" data-rank="${rank}" class="oa-leaderboard-row${isSelf ? ' is-self' : ''}" onclick="openUserFromTop('${escapeHTML(String(user.id))}')" style="display:flex;align-items:center;gap:8px;background:#14141f;border-radius:11px;padding:8px 9px;border:1px solid rgba(255,255,255,.06);cursor:pointer;">
                ${rankHtml}<div class="friend-avatar" style="width:36px;height:36px;font-size:14px;flex-shrink:0;">${avatarHtml}</div>
                <div class="oa-leader-main"><div class="oa-leader-name-line"><h3 style="color:${rank === 1 ? '#ffd778' : (isSelf ? '#c7bcff' : 'var(--text)')};">${escapeHTML(user.name || 'Игрок')}</h3>${badgeHtml}${titleChip}</div>${renderUserDetails(user)}</div>
            </div>`;
        }).join('');
        [...container.children].forEach((row, index) => {
            row.setAttribute('role', 'link'); row.tabIndex = 0;
            row.setAttribute('aria-label', 'Место ' + row.dataset.rank + '. Открыть профиль ' + (row.querySelector('h3')?.textContent || 'Игрок'));
            row.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); row.click(); } });
        });

        const leaderboardMore = document.getElementById('oa-leaderboard-more');
        if (leaderboardMore) leaderboardMore.hidden = rankedUsers.length <= 5;
        if (selfContainer) {
            if (MY_ID && me) {
                const place = meIndex + 1;
                selfContainer.innerHTML = `<button type="button" class="oa-self-rank" onclick="oaScrollToLeaderboardMe()" aria-label="Найти своё место в рейтинге">#${place}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
                selfContainer.style.display = 'block';
            } else {
                selfContainer.innerHTML = MY_ID ? '<div style="padding:12px 14px;margin:0 20px 12px;border-radius:12px;background:#14141f;color:#aaa;font-size:12px;">Ваш профиль пока не отображается в рейтинге.</div>' : '<div style="padding:12px 14px;margin:0 20px 12px;border-radius:12px;background:#14141f;color:#aaa;font-size:12px;">Войдите, чтобы увидеть своё место в топе.</div>';
                selfContainer.style.display = 'block';
            }
        }
        section.style.display = 'block';
    } catch (e) {
        console.error(e);
        section.style.display = 'none';
    }
}

function getAnimePremiereDate(anime) {
    const raw = anime?.premiereDate || anime?.premiere_date || anime?.aired_on || anime?.airedOn || anime?.releaseDate || anime?.release_date || anime?.aired?.from || anime?.aired?.string || '';
    if (!raw) return null;
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
}
function compareAnimePremiereDates(a, b) {
    const da = getAnimePremiereDate(a), db = getAnimePremiereDate(b);
    if (da && db) return da - db;
    if (da) return -1;
    if (db) return 1;
    return 0;
}
function formatPremiereDate(anime) {
    const d = getAnimePremiereDate(anime);
    if (!d) return 'Срок уточняется';
    const now = new Date();
    const days = Math.ceil((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    if (days <= 0) return 'Сегодня';
    if (days === 1) return 'Завтра';
    return `Через ${days} дн.`;
}
function getUpcomingReminderIds() {
    const value = oaReadPersonal('oa_upcoming_reminders', []);
    return Array.isArray(value) ? value.map(String) : [];
}
function getUpcomingReminderData() {
    const value = oaReadPersonal('oa_upcoming_reminder_data', {});
    return value && typeof value === 'object' ? value : {};
}
function saveUpcomingReminderData(data) { oaWritePersonal('oa_upcoming_reminder_data', data); }
function getSiteNotifications() {
    const value = oaReadPersonal('oa_notifications', []);
    return Array.isArray(value) ? value : [];
}
function saveSiteNotifications(list) { oaWritePersonal('oa_notifications', list.slice(-100)); }
function oaSetReminderButtonState(button, saved) {
    if (!button) return;
    button.classList.toggle('is-saved', Boolean(saved));
    button.setAttribute('aria-pressed', String(Boolean(saved)));
    const label = button.querySelector('span');
    if (label) label.textContent = saved ? '✓ Напомнить' : '＋ Напомнить';
    else button.textContent = saved ? '✓ Напомнить' : '＋ Напомнить';
}
function oaRefreshReminderUI() {
    const ids = new Set(getUpcomingReminderIds());
    const login = document.getElementById('oa-guest-login');
    if (login) login.hidden = Boolean(MY_ID);
    document.querySelectorAll('.upcoming-reminder[data-reminder-id]').forEach(button => {
        const saved = ids.has(button.dataset.reminderId) || ids.has(button.dataset.reminderAlias);
        oaSetReminderButtonState(button, saved);
    });
    renderNotificationPanel();
    updateHeroNotificationCount();
    checkUpcomingReminderDates();
}
function addSiteNotification(title, text, reminderId, kind = 'info') {
    const list = getSiteNotifications();
    list.unshift({ id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, title: String(title || 'Уведомление'), text: String(text || ''), reminderId: String(reminderId || ''), kind, createdAt: Date.now(), read: false });
    saveSiteNotifications(list); updateHeroNotificationCount();
}
function updateHeroNotificationCount() {
    const button = document.getElementById('heroNotificationButton');
    const badge = document.getElementById('heroNotificationCount');
    if (!badge) return;
    const unread = getSiteNotifications().filter(n => !n.read).length;
    badge.textContent = unread > 99 ? '99+' : String(unread);
    badge.classList.toggle('visible', unread > 0);
    if (button) button.setAttribute('aria-label', unread ? `Уведомления: ${unread} непрочитанных` : 'Уведомления');
}
function toggleUpcomingReminder(event, animeId) {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    if (!oaRequireAccount()) return;
    const btn = event?.currentTarget, id = String(animeId || '');
    if (!id) return;
    const ids = getUpcomingReminderIds(), data = getUpcomingReminderData(), index = ids.indexOf(id);
    if (index >= 0) {
        ids.splice(index, 1); delete data[id]; saveUpcomingReminderData(data);
        saveSiteNotifications(getSiteNotifications().filter(n => !(n.kind === 'reminder' && n.reminderId === id)));
        if (btn) oaSetReminderButtonState(btn, false);
        showToast('Напоминание удалено');
    } else {
        ids.push(id);
        const title = btn?.dataset?.title || 'Аниме', premiere = btn?.dataset?.premiere || '';
        data[id] = { id, title, premiere, savedAt: Date.now() }; saveUpcomingReminderData(data);
        addSiteNotification('Напоминание включено', `Добавлено напоминание о премьере «${title}».`, id, 'reminder');
        if (btn) oaSetReminderButtonState(btn, true);
        showToast('Напоминание добавлено');
    }
    oaWritePersonal('oa_upcoming_reminders', ids);
    updateHeroNotificationCount(); renderNotificationPanel();
}
function removeUpcomingReminder(event, reminderId) {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    if (!oaRequireAccount()) return;
    const id = String(reminderId || ''), ids = getUpcomingReminderIds().filter(x => x !== id);
    oaWritePersonal('oa_upcoming_reminders', ids);
    const data = getUpcomingReminderData(); delete data[id]; saveUpcomingReminderData(data);
    saveSiteNotifications(getSiteNotifications().filter(n => !(n.kind === 'reminder' && n.reminderId === id)));
    updateHeroNotificationCount(); renderNotificationPanel(); showToast('Напоминание удалено');
}
function checkUpcomingReminderDates() {
    if (!MY_ID) return;
    const ids = getUpcomingReminderIds(), data = getUpcomingReminderData(), now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(); let changed = false;
    ids.forEach(id => {
        const item = data[id]; if (!item || !item.premiere || item.notified) return;
        const date = new Date(item.premiere); if (Number.isNaN(date.getTime())) return;
        const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
        if (day <= today) {
            item.notified = true; changed = true;
            addSiteNotification('Премьера уже началась', `Проверьте выход аниме «${item.title || 'Аниме'}».`, id, 'premiere');
            if ('Notification' in window && Notification.permission === 'granted') { try { new Notification('OnikaAnime — премьера', { body: `Проверьте выход аниме «${item.title || 'Аниме'}».`, tag: `oa-premiere-${id}` }); } catch {} }
        }
    });
    if (changed) saveUpcomingReminderData(data); updateHeroNotificationCount();
}
function enableBrowserNotifications() {
    if (!oaRequireAccount()) return;
    const account = MY_ID;
    if (!('Notification' in window)) { showToast('Браузер не поддерживает системные уведомления'); return; }
    Notification.requestPermission().then(permission => {
        if (MY_ID !== account) return;
        if (permission === 'granted') { showToast('Системные уведомления включены'); checkUpcomingReminderDates(); }
        else showToast('Разрешение на уведомления не выдано');
        renderNotificationPanel();
    }).catch(() => showToast('Не удалось запросить разрешение'));
}
let oaNotificationPreviousFocus = null;
function openHeroNotifications(event) {
    if (event) { event.preventDefault(); event.stopPropagation(); }
    if (!oaRequireAccount()) return;
    const modal = document.getElementById('oaNotificationModal'); if (!modal) return;
    oaNotificationPreviousFocus = document.activeElement;
    saveSiteNotifications(getSiteNotifications().map(n => ({ ...n, read: true })));
    updateHeroNotificationCount(); renderNotificationPanel();
    modal.classList.add('open'); modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    modal.querySelector('.oa-notification-close')?.focus({ preventScroll: true });
}
function closeHeroNotifications(event) {
    if (event && event.target !== event.currentTarget) return;
    const modal = document.getElementById('oaNotificationModal');
    if (!modal?.classList.contains('open')) return;
    modal.classList.remove('open'); modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    oaNotificationPreviousFocus?.focus?.({ preventScroll: true });
}
document.addEventListener('keydown', event => {
    const modal = document.getElementById('oaNotificationModal');
    if (!modal?.classList.contains('open')) return;
    if (event.key === 'Escape') { event.preventDefault(); closeHeroNotifications(); }
    if (event.key === 'Tab') {
        const focusable = [...modal.querySelectorAll('button:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')];
        if (!focusable.length) return;
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
});
function renderNotificationPanel() {
    let modal = document.getElementById('oaNotificationModal');
    if (!modal) {
        modal = document.createElement('div'); modal.id = 'oaNotificationModal'; modal.className = 'oa-notification-modal'; modal.setAttribute('role', 'presentation'); modal.onclick = closeHeroNotifications;
        modal.setAttribute('aria-hidden', 'true');
        modal.innerHTML = '<section class="oa-notification-panel" role="dialog" aria-modal="true" aria-labelledby="oaNotificationTitle" aria-describedby="oaNotificationDescription"><header class="oa-notification-head"><div class="oa-notification-heading"><span class="oa-notification-heading-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span><div><h3 id="oaNotificationTitle">Уведомления</h3><p>Напоминания и события</p></div></div><div class="oa-notification-actions"><button type="button" class="oa-notification-enable" onclick="enableBrowserNotifications()" aria-label="Включить системные уведомления">Включить</button><button type="button" class="oa-notification-close" onclick="closeHeroNotifications()" aria-label="Закрыть окно уведомлений"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div></header><div id="oaNotificationList" class="oa-notification-list"></div><footer class="oa-notification-footer" id="oaNotificationDescription"><span class="oa-notification-footer-icon" aria-hidden="true">i</span><p>Напоминания хранятся на этом устройстве. Дату премьеры сайт проверяет, когда он открыт. Для уведомлений при закрытом сайте потребуется настройка push-сервера.</p></footer></section>';
        document.body.appendChild(modal);
    }
    const listEl = document.getElementById('oaNotificationList'); if (!listEl) return;
    const enableButton = modal.querySelector('.oa-notification-enable');
    if (enableButton) {
        const supported = 'Notification' in window;
        enableButton.textContent = !supported ? 'Недоступно' : (Notification.permission === 'granted' ? 'Включено ✓' : 'Включить');
        enableButton.disabled = !supported || Notification.permission === 'granted';
        enableButton.setAttribute('aria-label', !supported ? 'Системные уведомления не поддерживаются' : (Notification.permission === 'granted' ? 'Системные уведомления включены' : 'Включить системные уведомления'));
    }
    const notes = getSiteNotifications(), data = getUpcomingReminderData();
    const reminders = getUpcomingReminderIds().map(id => ({ id, ...(data[id] || {}) }));
    const noteHtml = notes.map(n => `<div class="oa-notification-item"><div><strong>${escapeHTML(n.title || 'Уведомление')}</strong><small>${escapeHTML(n.text || '')} · ${escapeHTML(new Date(n.createdAt || Date.now()).toLocaleDateString('ru-RU'))}</small></div></div>`).join('');
    const reminderHtml = reminders.map(r => {
        const d = r.premiere ? new Date(r.premiere) : null, label = d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('ru-RU') : 'дата уточняется';
        return `<div class="oa-notification-item"><div><strong>Напомнить о премьере</strong><small>${escapeHTML(r.title || 'Аниме')} · ${escapeHTML(label)}</small></div><button type="button" aria-label="Удалить напоминание" onclick="removeUpcomingReminder(event, '${escapeHTML(r.id)}')">Удалить</button></div>`;
    }).join('');
    listEl.innerHTML = noteHtml || reminderHtml ? `${noteHtml}${reminderHtml}` : '<div class="oa-notification-empty"><span class="oa-notification-empty-icon" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M32 9a17 17 0 0 0-17 17v9c0 5-2 9-6 13h46c-4-4-6-8-6-13v-9A17 17 0 0 0 32 9Z"/><path d="M25 54a8 8 0 0 0 14 0"/></svg></span><strong>Пока тихо</strong><span>Здесь появятся уведомления и напоминания о премьерах.</span><small>Нажми «Напомнить» на карточке аниме, чтобы ничего не пропустить.</small></div>';
}

function getUpcomingTrailerUrl(anime) {
    const value = anime?.trailerUrl || anime?.trailer_url || anime?.trailer?.url || '';
    return /^https?:\/\//i.test(String(value)) ? String(value) : '';
}

function renderSectionCards(container, items, fromScreen = 'home', { kind, offset = 0 } = {}) {
    if (!container) return;
    if (!items || items.length === 0) {
        container.innerHTML = '<div class="loading-text">Не удалось загрузить</div>';
        return;
    }
    const isAnnounced = kind === 'announced' || container.id === 'announced-list';
    const isSeasonal = kind === 'seasonal' || container.id === 'seasonal-list' || isAnnounced;
    const isUpcoming = !isAnnounced && (kind === 'upcoming' || container.id === 'upcoming-list');
    const renderItems = isUpcoming ? [...items].sort(compareAnimePremiereDates) : items;
    const isPopular = kind === 'popular' || container.id === 'popular-list';
    const cardAccess = kind ? ' role="button" tabindex="0"' : '';
    const statusLabels = { ongoing: 'Выходит', released: 'Завершено', anons: 'Анонс' };
    const cards = renderItems.map((anime, i) => {
        const title = escapeHTML(anime.title_ru || anime.title || 'Аниме');
        let img = safeUrl(anime.images?.jpg?.image_url);
        if (!img) img = PLACEHOLDER_POSTER;
        const eager = offset + i < 4;
        const image = `<img class="card-img" src="${escapeHTML(img)}" ${oaPosterFallbackAttr(anime, img)}
                 loading="${eager ? 'eager' : 'lazy'}" decoding="async" fetchpriority="${eager ? 'high' : 'low'}"
                 onerror="oaUseNextPoster(this)">`;
        if (isUpcoming) {
            const genres = (Array.isArray(anime.genres) ? anime.genres : []).slice(0, 2).map(g => escapeHTML(typeof g === 'string' ? g : (g?.russian || g?.name || ''))).filter(Boolean);
            const kindNames = { tv: 'ТВ', movie: 'Фильм', ova: 'OVA', ona: 'ONA', special: 'Спецвыпуск', tv_special: 'ТВ-спецвыпуск' };
            const rawKind = String(anime.kind || '').toLowerCase();
            const kind = escapeHTML(kindNames[rawKind] || anime.kind || 'Формат уточняется');
            const premiere = escapeHTML(formatPremiereDate(anime));
            const reminders = getUpcomingReminderIds();
            const saved = reminders.includes(String(anime.id)) || reminders.includes(String(anime.rawId || anime.shikimoriId || ''));
            const reminderId = escapeHTML(String(anime.id || anime.rawId || anime.shikimoriId || ''));
            const trailerUrl = getUpcomingTrailerUrl(anime);
            const trailer = trailerUrl ? `<a class="upcoming-trailer" href="${escapeHTML(trailerUrl)}" target="_blank" rel="noopener noreferrer" aria-label="Открыть трейлер" onclick="event.stopPropagation()">▶ Трейлер</a>` : '';
            return `<div class="card upcoming-card"${cardAccess} onclick="openAnimeDetail('${escapeHTML(anime.id)}', '${fromScreen}')">
                ${image}
                <div class="upcoming-card-top"><span class="upcoming-soon-badge">Скоро выйдет</span>${trailer}</div>
                <div class="upcoming-card-info"><div class="upcoming-premiere">${premiere}</div>${genres.length ? `<div class="upcoming-genres">${genres.map(g => `<span>${escapeHTML(g)}</span>`).join('')}</div>` : ''}<div class="upcoming-title">${title}</div><div class="upcoming-meta">${kind} ${oaAgeBadge(anime)}</div><button type="button" class="upcoming-reminder${saved ? ' is-saved' : ''}" aria-pressed="${saved}" data-reminder-id="${reminderId}" data-reminder-alias="${escapeHTML(anime.rawId || anime.shikimoriId || '')}" data-title="${title}" data-premiere="${escapeHTML(String(anime.premiereDate || anime.premiere_date || anime.aired_on || anime.airedOn || anime.releaseDate || anime.release_date || anime.aired?.from || ''))}" onclick="toggleUpcomingReminder(event, '${reminderId}')">${saved ? '✓ Напомнить' : '＋ Напомнить'}</button></div>
            </div>`;
        }
        if (isSeasonal) {
            const statusKey = String(anime.status || '').toLowerCase();
            const status = statusLabels[statusKey] || '';
            const statusClass = statusKey === 'released' ? 'is-released' : statusKey === 'anons' ? 'is-announced' : statusKey === 'ongoing' ? 'is-ongoing' : '';
            const scoreValue = Number(anime.score);
            const rating = Number.isFinite(scoreValue) && scoreValue > 0 ? scoreValue.toFixed(1) : '';
            const voteCount = Number(anime.ratingVotes) || 0;
            const ratingLabel = rating ? `★ ${escapeHTML(rating)}${voteCount > 0 ? ` · ${escapeHTML(voteCount.toLocaleString('ru-RU'))}` : ''}` : '';
            const format = escapeHTML(anime.kind || 'TV');
            const episodeCount = Number(anime.episodes);
            const episodes = Number.isFinite(episodeCount) && episodeCount > 0 ? `${episodeCount} серий` : '';
            const meta = [format, episodes].filter(Boolean).join(' · ');
            const genres = (Array.isArray(anime.genres) ? anime.genres : []).slice(0, 2).map(g => escapeHTML(g)).filter(Boolean);
            const airingDate = anime.nextEpisodeAt || anime.next_episode_at || anime.nextAiringEpisode?.at || anime.nextAiringEpisode?.airingAt || '';
            let airingLabel = '';
            if (airingDate) {
                const airing = new Date(airingDate);
                if (!Number.isNaN(airing.getTime())) {
                    const now = new Date();
                    const sameDay = airing.toDateString() === now.toDateString();
                    const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
                    const isTomorrow = airing.toDateString() === tomorrow.toDateString();
                    const dayLabel = sameDay ? 'сегодня' : isTomorrow ? 'завтра' : airing.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
                    const timeLabel = airing.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
                    const epNumber = anime.nextEpisodeNumber || anime.next_episode || anime.nextAiringEpisode?.episode;
                    airingLabel = `${epNumber ? `Серия ${escapeHTML(String(epNumber))} · ` : ''}${dayLabel}, ${timeLabel}`;
                }
            }
            return `<div class="card seasonal-card"${cardAccess} onclick="openAnimeDetail('${escapeHTML(anime.id)}', '${fromScreen}')">
                ${image}
                <div class="seasonal-card-top">${status ? `<span class="seasonal-status ${statusClass}">${escapeHTML(status)}</span>` : '<span></span>'}${ratingLabel ? `<span class="seasonal-rating" title="Оценка${voteCount ? ' · число оценок' : ''}">${ratingLabel}</span>` : ''}</div>
                <div class="seasonal-card-info">${airingLabel ? `<div class="seasonal-airing">🕒 ${airingLabel}</div>` : ''}${genres.length ? `<div class="seasonal-genres">${genres.map(g => `<span>${g}</span>`).join('')}</div>` : ''}<div class="seasonal-title">${title}</div>${String(anime.description || anime.synopsis || '').trim() && !/^описание отсутствует\.?$/i.test(String(anime.description || anime.synopsis || '').trim()) ? `<div class="seasonal-description">${escapeHTML(String(anime.description || anime.synopsis).trim())}</div>` : ''}<div class="seasonal-meta">${meta} ${oaAgeBadge(anime)}</div></div>
            </div>`;
        }
        if (isPopular) {
            const statusKey = String(anime.status || '').toLowerCase();
            const statusText = statusLabels[statusKey] || '';
            const statusClass = statusKey === 'released' ? 'is-released' : statusKey === 'anons' ? 'is-announced' : statusKey === 'ongoing' ? 'is-ongoing' : '';
            const kindText = String(anime.kind || '').trim();
            const episodeCountPopular = Number(anime.episodes);
            const episodeText = Number.isFinite(episodeCountPopular) && episodeCountPopular > 0 ? `${episodeCountPopular} серий` : '';
            const popularMeta = [kindText, episodeText].filter(Boolean).map(x => escapeHTML(x)).join(' · ');
            const popularGenres = (Array.isArray(anime.genres) ? anime.genres : []).slice(0, 2).map(g => escapeHTML(g)).filter(Boolean);
            return `<div class="card popular-card"${cardAccess} onclick="openAnimeDetail('${escapeHTML(anime.id)}', '${fromScreen}')">${image}<div class="popular-rank">#${offset + i + 1}</div>${oaAgeBadge(anime, 'top-right')}<div class="popular-card-info">${popularGenres.length ? `<div class="popular-genres">${popularGenres.map(g => `<span>${g}</span>`).join('')}</div>` : ''}<div class="popular-title">${title}</div>${statusText || popularMeta ? `<div class="popular-meta">${statusText ? `<span class="oa-card-status ${statusClass}">${escapeHTML(statusText)}</span>` : ''}${statusText && popularMeta ? ' · ' : ''}${popularMeta}</div>` : ''}</div></div>`;
        }
        return `<div class="card" onclick="openAnimeDetail('${escapeHTML(anime.id)}', '${fromScreen}')">${image}<div class="card-title">${title}</div></div>`;
    }).join('');
    if (offset) container.insertAdjacentHTML('beforeend', cards);
    else container.innerHTML = cards;
}

let oaCollection = null;
const OA_COLLECTION_SIZE = 24;

function openOaCollection(kind) {
    const titles = { seasonal: 'Новинки сезона', popular: 'Популярное сейчас', upcoming: 'Скоро выйдет' };
    if (!Object.hasOwn(titles, kind)) return;
    oaCollection?.controller?.abort();
    oaCollection = { kind, page: 1, seen: new Set(), homeY: window.scrollY };
    const heading = document.getElementById('oa-collection-title');
    const grid = document.getElementById('oa-collection-grid');
    heading.textContent = titles[kind];
    grid.replaceChildren();
    grid.onkeydown = event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const card = event.target.closest('.card');
        if (!card || card !== event.target) return;
        event.preventDefault();
        card.click();
    };
    switchTab('collection');
    window.scrollTo(0, 0);
    heading.focus({ preventScroll: true });
    loadOaCollection();
}

function goBackFromOaCollection() {
    const collection = oaCollection;
    oaCollection = null;
    collection?.controller?.abort();
    switchTab('home');
    document.getElementById(`oa-open-${collection?.kind}`)?.focus({ preventScroll: true });
    window.scrollTo(0, collection?.homeY || 0);
}

async function loadOaCollection() {
    const state = oaCollection;
    if (!state || state.controller || state.done) return;
    const grid = document.getElementById('oa-collection-grid');
    const status = document.getElementById('oa-collection-status');
    const more = document.getElementById('oa-collection-more');
    const controller = state.controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const nextViaButton = document.activeElement === more;
    grid.setAttribute('aria-busy', 'true');
    more.disabled = true;
    status.textContent = 'Загрузка…';
    try {
        const items = state.kind === 'seasonal'
            ? await API.getSeasonal(OA_COLLECTION_SIZE, controller.signal, state.page)
            : state.kind === 'upcoming'
                ? await API.getUpcoming(OA_COLLECTION_SIZE, controller.signal, state.page)
                : await API.getTopRated(OA_COLLECTION_SIZE, controller.signal, state.page);
        const ids = new Set();
        const fresh = items.filter(item => {
            const id = String(item.id || '');
            if (!id || state.seen.has(id) || ids.has(id)) return false;
            ids.add(id);
            return true;
        });
        if (oaCollection !== state) return;
        if (fresh.length) {
            await Promise.race([applyCustomAnimeImagesBatch(fresh).catch(() => {}), new Promise(resolve => setTimeout(resolve, 1800))]);
            if (oaCollection !== state) return;
            const offset = state.seen.size;
            renderSectionCards(grid, fresh, 'collection', { kind: state.kind, offset });
            ids.forEach(id => state.seen.add(id));
            if (nextViaButton && document.getElementById('screen-collection').classList.contains('active')) grid.children[offset]?.focus({ preventScroll: true });
        }
        state.done = items.length < OA_COLLECTION_SIZE || fresh.length === 0;
        state.page++;
        status.textContent = state.seen.size ? '' : 'В этой подборке пока нет аниме.';
        more.textContent = 'Показать ещё';
        more.hidden = state.done;
    } catch {
        if (oaCollection !== state) return;
        status.textContent = 'Не удалось загрузить подборку.';
        more.textContent = 'Повторить';
        more.hidden = false;
    } finally {
        clearTimeout(timer);
        if (oaCollection === state) {
            state.controller = null;
            more.disabled = false;
            grid.removeAttribute('aria-busy');
        }
    }
}

// ==========================================
// 13. ГЛАВНАЯ — СЛАЙДЕР
// ==========================================
let heroData = [], currentSlide = 0, slideInterval, sectionObserverInstance = null;

function getSectionObserver() {
    if (!sectionObserverInstance) {
        sectionObserverInstance = new IntersectionObserver((entries) => {
            entries.forEach(entry => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('fade-in-section');
                    sectionObserverInstance.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1 });
    }
    return sectionObserverInstance;
}

let heroParallaxAttached = false;

function oaHomeAnimeStatus(anime) {
    const value = anime?.status?.name || anime?.status?.label || anime?.status || '';
    return String(value).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
}

async function loadHomePage() {
    const seasonalList = document.getElementById('seasonal-list');
    const popularList = document.getElementById('popular-list');
    const upcomingList = document.getElementById('announced-list');
    const heroSlider = document.getElementById('heroSlider');
    const heroProgressBar = document.getElementById('heroProgressBar');

    if (seasonalList) seasonalList.innerHTML = Skeletons.cards(4);
    if (popularList) popularList.innerHTML = Skeletons.cards(4);
    if (upcomingList) upcomingList.innerHTML = Skeletons.cards(4);
    if (heroSlider) heroSlider.innerHTML = `<div class="hero-slide active"><div style="position:absolute;inset:0;background:linear-gradient(135deg,#1a1a24,#12121a);"></div></div>`;
    if (heroProgressBar) heroProgressBar.innerHTML = '';

    let home;
    try {
        home = await API.getHome();
        if (home.errors?.length) console.warn('Часть блоков главной не загрузилась:', home.errors);
    } catch (error) {
        console.warn('Home API недоступен, использую прежние запросы:', error);
        const fallback = await Promise.allSettled([
            API.getRandom(5), API.getSeasonal(6), API.getTopRated(6), API.getUpcoming(6)
        ]);
        home = {
            hero: fallback[0].status === 'fulfilled' ? fallback[0].value : [],
            seasonal: fallback[1].status === 'fulfilled' ? fallback[1].value : [],
            popular: fallback[2].status === 'fulfilled' ? fallback[2].value : [],
            upcoming: fallback[3].status === 'fulfilled' ? fallback[3].value : []
        };
    }

    const heroItems = { status: 'fulfilled', value: Array.isArray(home.hero) ? home.hero : [] };
    // Enforce section status in the UI as well as in /api/home. This also protects
    // the shelves when the API fallback path is used or an upstream returns mixed statuses.
    const seasonalItems = {
        status: 'fulfilled',
        value: (Array.isArray(home.seasonal) ? home.seasonal : []).filter(anime => oaHomeAnimeStatus(anime) === 'ongoing')
    };
    const popularItems = { status: 'fulfilled', value: Array.isArray(home.popular) ? home.popular : [] };
    const upcomingItems = {
        status: 'fulfilled',
        value: (Array.isArray(home.upcoming) ? home.upcoming : []).filter(anime => oaHomeAnimeStatus(anime) === 'anons')
    };

    if (heroItems.value.length) {
        heroData = heroItems.value.map(a => ({
            id: a.id,
            title: a.title_ru || a.russian || a.name || 'Аниме',
            banner: a.banner_url || a.banner || '',
            poster: a.images?.jpg?.image_url || a.poster || '',
            posterCandidates: a.posterCandidates || a.images?.jpg?.alternatives || [],
            score: a.score ? Number(a.score).toFixed(1) : '?',
            type: a.kind || 'TV',
            contentRating: a.contentRating,
            year: a.year || '',
            episodes: a.episodes || a.episodes_count || null,
            synopsis: a.description || a.synopsis || ''
        }));
    } else heroData = [];
    initHeroSlider();

    const fill = (list, settled, emptyMsg, kind) => {
        if (!list) return;
        if (settled.value.length) renderSectionCards(list, settled.value, 'home', kind ? { kind } : undefined);
        else list.innerHTML = `<div class="loading-text">${emptyMsg}</div>`;
        if (kind && settled.value.length) {
            const more = document.createElement('button');
            more.type = 'button';
            more.className = 'oa-home-more';
            more.textContent = 'Ещё ›';
            more.setAttribute('aria-label', kind === 'announced' ? 'Ещё анонсы' : kind === 'seasonal' ? 'Ещё новинки сезона' : 'Ещё популярное аниме');
            more.addEventListener('click', () => openOaCollection(kind === 'announced' ? 'upcoming' : kind));
            list.append(more);
        }
    };
    fill(seasonalList, seasonalItems, 'Не удалось загрузить', 'seasonal');
    fill(popularList, popularItems, 'Не удалось загрузить', 'popular');
    fill(upcomingList, upcomingItems, 'Пока нет анонсов', 'announced');
    initDesktopCarouselControls();

    // Optional metadata must never block the first paint of the home screen.
    // Fetch missing descriptions and external Kitsu banners after cards are visible.
    void (async () => {
        const hasDescription = value => {
            const text = String(value || '').trim();
            return !!text && !/^описание отсутствует\.?$/i.test(text);
        };
        const descriptionTargets = [
            ...heroItems.value.map(anime => ({ anime, type: 'hero' })),
            ...seasonalItems.value.map(anime => ({ anime, type: 'seasonal' }))
        ].filter(({ anime }) => !hasDescription(anime?.description) && !hasDescription(anime?.synopsis));
        await processWithLimit(descriptionTargets, 4, async ({ anime, type }) => {
            const id = String(anime?.id || anime?.rawId || anime?.shikimoriId || '').replace(/^shikimori_/, '');
            if (!/^[1-9]\d*$/.test(id)) return;
            try {
                const details = await API_Shikimori.request('/animes/' + encodeURIComponent(id));
                const description = String(details?.description || details?.synopsis || '').trim();
                if (!hasDescription(description)) return;
                anime.description = description;
                if (type === 'hero') {
                    const index = heroItems.value.indexOf(anime);
                    const slide = document.querySelector('.hero-slide[data-index="' + index + '"] .hero-content');
                    if (slide && !slide.querySelector('.hero-synopsis')) {
                        const paragraph = document.createElement('p');
                        paragraph.className = 'hero-synopsis';
                        paragraph.textContent = description.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0,180);
                        slide.querySelector('.hero-meta')?.after(paragraph);
                    }
                } else {
                    const index = seasonalItems.value.indexOf(anime);
                    const card = seasonalList?.querySelectorAll('.seasonal-card')[index];
                    const info = card?.querySelector('.seasonal-card-info');
                    if (info && !info.querySelector('.seasonal-description')) {
                        const paragraph = document.createElement('div');
                        paragraph.className = 'seasonal-description';
                        paragraph.textContent = description;
                        info.querySelector('.seasonal-title')?.after(paragraph);
                    }
                }
            } catch (error) {
                console.warn('Home description enrichment unavailable:', id, error);
            }
        });
        await Promise.all([heroItems, seasonalItems, popularItems, upcomingItems].map(result =>
            applyCustomAnimeImagesBatch(result.value || [])
        ));
        heroItems.value.forEach((anime,index) => {
            const banner = safeUrl(anime.banner_url || anime.banner);
            const poster = safeUrl(anime.images?.jpg?.image_url || anime.poster);
            const image = banner && banner !== poster ? banner : poster;
            const background = document.getElementById('hero-bg-poster-' + index);
            if (background && image) {
                background.style.backgroundImage = "url('" + image.replace(/['\\]/g,'') + "')";
                background.style.setProperty('--oa-hero-image',"url('" + image.replace(/['\\]/g,'') + "')");
            }
        });
    })();

    loadTopUsers();

    const obs = getSectionObserver();
    document.querySelectorAll('.content-section').forEach(sec => {
        sec.classList.remove('fade-in-section');
        obs.observe(sec);
    });
}


function initDesktopCarouselControls() {
    ['continue-list', 'seasonal-list', 'popular-list', 'announced-list'].forEach((listId) => {
        const list = document.getElementById(listId);
        const section = list?.closest('.content-section');
        if (!list || !section) return;
        if (listId === 'continue-list' && !list.children.length) return;
        if (section.querySelector('.oa-desktop-carousel-controls')) {
            section.__oaUpdateCarouselArrows?.();
            return;
        }
        const controls = document.createElement('div');
        controls.className = 'oa-desktop-carousel-controls';
        controls.setAttribute('aria-label', listId === 'continue-list' ? 'Перелистывание продолжения просмотра' : 'Перелистывание аниме');
        controls.innerHTML = `
            <button type="button" class="oa-desktop-arrow oa-desktop-arrow-prev" aria-label="Предыдущие аниме">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
            </button>
            <button type="button" class="oa-desktop-arrow oa-desktop-arrow-next" aria-label="Следующие аниме">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
            </button>`;
        const prevButton = controls.querySelector('.oa-desktop-arrow-prev');
        const nextButton = controls.querySelector('.oa-desktop-arrow-next');
        const updateArrowVisibility = () => {
            const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
            const position = Math.max(0, list.scrollLeft);
            // Allow for fractional layout pixels and the trailing "Ещё" button.
            const atStart = position <= 8;
            const atEnd = maxScroll <= 8 || maxScroll - position <= 48;
            prevButton.hidden = atStart;
            nextButton.hidden = atEnd;
            prevButton.disabled = atStart;
            nextButton.disabled = atEnd;
            prevButton.setAttribute('aria-hidden', String(atStart));
            nextButton.setAttribute('aria-hidden', String(atEnd));
        };
        section.__oaUpdateCarouselArrows = updateArrowVisibility;
        const scrollCarousel = (direction) => {
            const distance = Math.max(420, list.clientWidth * 0.72) * direction;
            if (typeof list.scrollBy === 'function') {
                try { list.scrollBy({ left: distance, behavior: 'smooth' }); }
                catch (_) { list.scrollLeft += distance; }
            } else {
                list.scrollLeft += distance;
            }
            updateArrowVisibility();
            window.setTimeout(updateArrowVisibility, 180);
            window.setTimeout(updateArrowVisibility, 500);
            window.setTimeout(updateArrowVisibility, 900);
        };
        prevButton.addEventListener('click', () => scrollCarousel(-1));
        nextButton.addEventListener('click', () => scrollCarousel(1));
        list.addEventListener('scroll', updateArrowVisibility, { passive: true });
        list.addEventListener('scrollend', updateArrowVisibility);
        window.addEventListener('resize', updateArrowVisibility);
        section.append(controls);
        updateArrowVisibility();
        window.setTimeout(updateArrowVisibility, 250);
    });
}

function initDesktopHeroControls() {
    const hero = document.getElementById('heroSection');
    if (!hero || hero.querySelector('.oa-desktop-hero-controls')) return;
    const controls = document.createElement('div');
    controls.className = 'oa-desktop-hero-controls';
    controls.innerHTML = `
        <button type="button" class="oa-desktop-arrow oa-desktop-hero-prev" aria-label="Предыдущий баннер">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button type="button" class="oa-desktop-arrow oa-desktop-hero-next" aria-label="Следующий баннер">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
        </button>`;
    controls.querySelector('.oa-desktop-hero-prev').addEventListener('click', () => {
        if (!heroData?.length) return;
        currentSlide = (currentSlide - 1 + heroData.length) % heroData.length;
        goToSlide(currentSlide);
        startSlideShow();
    });
    controls.querySelector('.oa-desktop-hero-next').addEventListener('click', () => {
        nextSlide();
        startSlideShow();
    });
    hero.append(controls);
}

function initHeroSlider() {
    const slider = document.getElementById('heroSlider');
    const progressBar = document.getElementById('heroProgressBar');
    if (!slider || !heroData || heroData.length === 0) return;
    let sliderHTML = '';
    heroData.forEach((anime, index) => {
        const episodeLabel = anime.episodes ? `${escapeHTML(anime.episodes)} серий` : '';
        const metaParts = [anime.score && anime.score !== '?' ? `★ ${escapeHTML(anime.score)}` : '', anime.year ? escapeHTML(anime.year) : '', anime.type ? escapeHTML(anime.type) : '', episodeLabel].filter(Boolean);
        const synopsisText = String(anime.synopsis || '').replace(/<[^>]*>/g, ' ').replace(/\[\[[^\]]*\]\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 180);
        const synopsisHTML = synopsisText ? `<p class="hero-synopsis">${escapeHTML(synopsisText)}${synopsisText.length >= 180 ? '…' : ''}</p>` : '';
        const bannerUrl = safeUrl(anime.banner);
        const posterUrl = safeUrl(anime.poster) || PLACEHOLDER_POSTER;
        const heroImageUrl = bannerUrl && bannerUrl !== posterUrl ? bannerUrl : posterUrl;
        const heroBackground = `url('${heroImageUrl}')`;
        sliderHTML += `<div class="hero-slide ${index === 0 ? 'active' : ''}" data-index="${index}"><div class="hero-bg-poster" id="hero-bg-poster-${index}" style="--oa-hero-image: ${heroBackground}; background-image: ${heroBackground}; background-position: center top;"></div><div class="hero-gradient"></div><div class="hero-content"><span class="hero-kicker">В ФОКУСЕ</span><h1 class="hero-title">${escapeHTML(anime.title)}</h1><div class="hero-meta">${metaParts.map((item, metaIndex) => `<span class="hero-meta-item ${metaIndex === 0 && anime.score !== '?' ? 'hero-meta-rating' : ''}">${item}</span>`).join('<span class="hero-meta-separator">·</span>')}${oaAgeBadge(anime)}</div>${synopsisHTML}<div class="hero-actions"><button class="btn-primary" onclick="openAnimeDetail('${escapeHTML(anime.id)}', 'home')">▶ Смотреть</button><button class="btn-icon-heart" aria-label="Добавить в список" onclick="openStatusModal('${escapeHTML(anime.id)}', this)"><svg><use href="#oa-bookmark"></use></svg></button></div></div></div>`;
    });
    slider.innerHTML = sliderHTML;
    // Slightly enlarge only low-resolution hero images; full-size banners keep their normal framing.
    slider.querySelectorAll('.hero-bg-poster').forEach((element) => {
        const background = getComputedStyle(element).backgroundImage;
        const match = background.match(/url\(["']?(.*?)["']?\)/);
        if (!match?.[1]) return;
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => {
            if (image.naturalWidth > 0 && image.naturalWidth < 1200) {
                element.classList.add('oa-hero-banner-small');
            }
        };
        image.src = match[1];
    });
    initDesktopHeroControls();
    if (progressBar) progressBar.replaceChildren();
    const notificationSlot = document.getElementById('homeNotificationSlot');
    if (notificationSlot) notificationSlot.innerHTML = `<button type="button" id="heroNotificationButton" class="hero-notification-button" aria-label="Уведомления" onclick="openHeroNotifications(event)"><svg aria-hidden="true"><use href="#oa-bell"></use></svg><span id="heroNotificationCount" class="hero-notification-count"></span></button>`;
    renderNotificationPanel(); updateHeroNotificationCount(); checkUpcomingReminderDates();
    startSlideShow();
    addSwipeSupport(slider);
    if (!heroParallaxAttached) { addHeroParallax(); heroParallaxAttached = true; }
}

function addHeroParallax() {
    const hero = document.getElementById('heroSection');
    if (!hero) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    hero.addEventListener('mousemove', (e) => {
        const rect = hero.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        const activeBg = document.querySelector('.hero-slide.active .hero-bg-poster');
        if (activeBg) activeBg.style.transform = `translate(${x * 15}px, ${y * 15}px)`;
    });
    hero.addEventListener('mouseleave', () => {
        const activeBg = document.querySelector('.hero-slide.active .hero-bg-poster');
        if (activeBg) activeBg.style.transform = '';
    });
}

function goToSlide(index) {
    const slides = document.querySelectorAll('.hero-slide');
    slides.forEach(s => s.classList.remove('active'));
    if (slides[index]) slides[index].classList.add('active');
    currentSlide = index;
}
function nextSlide() {
    if (heroData.length === 0) return;
    currentSlide = (currentSlide + 1) % heroData.length;
    goToSlide(currentSlide);
}
function startSlideShow() {
    if (slideInterval) clearInterval(slideInterval);
    slideInterval = setInterval(nextSlide, 5000);
}
function stopSlideShow() {
    if (slideInterval) { clearInterval(slideInterval); slideInterval = null; }
}
function addSwipeSupport(element) {
    let touchStartX = 0;
    element.addEventListener('touchstart', e => { touchStartX = e.changedTouches[0].screenX; stopSlideShow(); }, { passive: true });
    element.addEventListener('touchend', e => {
        const diff = touchStartX - e.changedTouches[0].screenX;
        if (diff > 50) nextSlide();
        else if (diff < -50) {
            currentSlide = (currentSlide - 1 + heroData.length) % heroData.length;
            goToSlide(currentSlide);
        }
        startSlideShow();
    }, { passive: true });
}



/* ==========================================
   РАСПИСАНИЕ ВЫХОДА СЕРИЙ
   Fresh data comes from the fixed Shikimori calendar endpoint via Onika API edge.
   The edge cache is used only as a transient-failure fallback for this exact query.
========================================== */
let oaCalendarItems = [];
let oaCalendarSelectedDay = 'all';
let oaCalendarRequestController = null;
let oaCalendarRequestVersion = 0;

function oaCalendarDateLabel(date, compact = false) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const delta = Math.round((day - start) / 86400000);
    if (delta === 0) return compact ? 'Сегодня' : 'Сегодня, ' + date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    if (delta === 1) return compact ? 'Завтра' : 'Завтра, ' + date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    return date.toLocaleDateString('ru-RU', compact
        ? { weekday: 'short', day: 'numeric' }
        : { weekday: 'long', day: 'numeric', month: 'long' });
}

function oaCalendarDayKey(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

function oaCalendarEntryDate(row) {
    const value = row?.next_episode_at || row?.nextEpisodeAt || row?.next_episode?.at || null;
    if (typeof value !== 'string' || !value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

let oaCalendarRangeDays = 8;
function oaShowMoreCalendar() {
    if (oaCalendarRangeDays >= 30) return;
    oaCalendarRangeDays = 30;
    oaRenderReleaseCalendar();
}

function oaCalendarVisibleItems() {
    const now = Date.now();
    const end = now + oaCalendarRangeDays * 86400000;
    return oaCalendarItems.map(row => ({ row, date: oaCalendarEntryDate(row) }))
        .filter(item => item.date && item.date.getTime() >= now - 60 * 60 * 1000 && item.date.getTime() <= end)
        .sort((a, b) => a.date - b.date);
}

function oaRenderCalendarDayFilters(items) {
    const container = document.getElementById('oa-home-calendar-days');
    if (!container) return;
    const days = new Map();
    items.forEach(item => {
        const key = oaCalendarDayKey(item.date);
        if (!days.has(key)) days.set(key, item.date);
    });
    const options = [{ key: 'all', label: 'Все дни' }, ...[...days.entries()].map(([key, date]) => ({ key, label: oaCalendarDateLabel(date, true) }))];
    if (!options.some(option => option.key === oaCalendarSelectedDay)) oaCalendarSelectedDay = 'all';
    container.replaceChildren(...options.map(option => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'oa-calendar-day' + (option.key === oaCalendarSelectedDay ? ' active' : '');
        button.textContent = option.label;
        button.setAttribute('aria-pressed', String(option.key === oaCalendarSelectedDay));
        button.addEventListener('click', () => {
            oaCalendarSelectedDay = option.key;
            oaRenderReleaseCalendar();
        });
        return button;
    }));
}

function oaRenderReleaseCalendar() {
    const list = document.getElementById('oa-home-calendar-list');
    const status = document.getElementById('oa-home-calendar-status');
    if (!list) return;
    const items = oaCalendarVisibleItems();
    const more = document.getElementById('oa-home-calendar-more');
    if (more) {
        const now = Date.now();
        more.hidden = !(oaCalendarRangeDays < 30 && oaCalendarItems.some(row => {
            const date = oaCalendarEntryDate(row);
            return date && date.getTime() > now + oaCalendarRangeDays * 86400000 && date.getTime() <= now + 30 * 86400000;
        }));
    }
    oaRenderCalendarDayFilters(items);
    const visible = oaCalendarSelectedDay === 'all'
        ? items
        : items.filter(item => oaCalendarDayKey(item.date) === oaCalendarSelectedDay);
    list.replaceChildren();
    if (!visible.length) {
        const empty = document.createElement('div');
        empty.className = 'oa-calendar-empty';
        empty.textContent = items.length ? 'На этот день серий не запланировано.' : 'В ближайшие дни расписание пока пустое.';
        list.append(empty);
        if (status) status.textContent = items.length ? 'Выберите другой день.' : 'Расписание обновлено. Ближайших серий пока нет.';
        return;
    }
    const groups = new Map();
    visible.forEach(item => {
        const key = oaCalendarDayKey(item.date);
        if (!groups.has(key)) groups.set(key, { date: item.date, rows: [] });
        groups.get(key).rows.push(item.row);
    });
    for (const group of groups.values()) {
        const section = document.createElement('section');
        section.className = 'oa-calendar-group';
        const heading = document.createElement('h2');
        heading.textContent = oaCalendarDateLabel(group.date);
        section.append(heading);
        for (const row of group.rows) {
            const anime = row?.anime || {};
            const id = String(anime.id || '');
            const title = anime.russian || anime.name || 'Без названия';
            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'oa-calendar-card';
            const poster = document.createElement('img');
            poster.className = 'oa-calendar-poster';
            poster.alt = '';
            poster.loading = 'lazy';
            poster.decoding = 'async';
            const imageUrl = safeUrl(anime.image?.original || anime.image?.preview || anime.poster);
            poster.src = imageUrl || PLACEHOLDER_POSTER;
            poster.onerror = () => { poster.onerror = null; poster.src = PLACEHOLDER_POSTER; };
            const info = document.createElement('span');
            info.className = 'oa-calendar-info';
            const name = document.createElement('strong');
            name.textContent = title;
            const episode = document.createElement('span');
            episode.className = 'oa-calendar-episode';
            episode.textContent = Number(row.next_episode) > 0 ? 'Следующая серия: ' + row.next_episode : 'Новая серия';
            const time = document.createElement('span');
            time.className = 'oa-calendar-time';
            const date = oaCalendarEntryDate(row);
            time.textContent = date ? date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '';
            info.append(name, episode, time);
            card.append(poster, info);
            card.setAttribute('aria-label', title + ', ' + episode.textContent + ', ' + time.textContent);
            if (/^[1-9]\d{0,14}$/.test(id)) card.addEventListener('click', () => openAnimeDetail(id, 'home'));
            else if ((anime.anilist_id || anime.tenrai_id) && title !== 'Без названия') card.addEventListener('click', () => {
                switchTab('catalog');
                const input = document.getElementById('search-input');
                if (input) input.value = title;
                currentFilters.search = title;
                loadCatalog(true);
            });
            else card.disabled = true;
            section.append(card);
        }
        list.append(section);
    }
    if (status) status.textContent = 'Показано ' + visible.length + ' запланированных эпизодов.';
}

document.addEventListener('click', event => {
    const retryButton = event.target.closest('#oa-home-calendar-retry');
    if (!retryButton) return;
    event.preventDefault();
    event.stopPropagation();
    if (retryButton.disabled) return;
    retryButton.disabled = true;
    loadOaReleaseCalendar();
});

async function loadOaReleaseCalendar() {
    const list = document.getElementById('oa-home-calendar-list');
    const status = document.getElementById('oa-home-calendar-status');
    const retry = document.getElementById('oa-home-calendar-retry');
    if (!list || !status) return;
    oaCalendarRequestController?.abort();
    const controller = new AbortController();
    oaCalendarRequestController = controller;
    const request = ++oaCalendarRequestVersion;
    const timer = setTimeout(() => controller.abort(), 25000);
    list.setAttribute('aria-busy', 'true');
    status.textContent = 'Загружаем расписание…';
    if (retry) { retry.hidden = true; retry.disabled = false; }
    if (!oaCalendarItems.length) list.replaceChildren();
    try {
        const payload = await API_Shikimori.getCalendar(controller.signal);
        const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : null;
        if (!rows) throw new Error('Shikimori calendar вернул неожиданный формат');
        if (request !== oaCalendarRequestVersion || !document.getElementById('screen-home')?.classList.contains('active')) return;
        // Calendar is a dedicated Shikimori feed. Do not apply catalog kind filters here.
        oaCalendarItems = rows.map(row => ({
            ...row,
            next_episode_at: row?.next_episode_at || row?.nextEpisodeAt || null,
            next_episode: row?.next_episode ?? row?.nextEpisode ?? null,
            anime: row?.anime || null
        })).filter(row => row.anime && !oaShikiHasHentai(row.anime) && oaCalendarEntryDate(row));
        oaCalendarRangeDays = 8;
        oaCalendarSelectedDay = 'all';
        oaRenderReleaseCalendar();
    } catch (error) {
        if (request !== oaCalendarRequestVersion || error?.name === 'AbortError') return;
        list.replaceChildren();
        const more = document.getElementById('oa-home-calendar-more');
        if (more) more.hidden = true;
        status.textContent = error?.name === 'TimeoutError' ? 'Сервис расписания отвечает слишком долго. Попробуйте загрузить ещё раз.' : 'Не удалось получить расписание. Проверьте подключение и попробуйте ещё раз.';
        if (retry) retry.hidden = false;
        oaDebug('calendar_load_failed',{name:error?.name,message:error?.message,status:error?.status});
        console.warn('Календарь серий недоступен:', error);
    } finally {
        clearTimeout(timer);
        if (oaCalendarRequestController === controller) oaCalendarRequestController = null;
        if (request === oaCalendarRequestVersion) list.removeAttribute('aria-busy');
    }
}

// ==========================================
// 14. ДОСТИЖЕНИЯ И XP
// ==========================================
const OA_ACH_RARITY = {
    common: ['Обычное','#cdd2e5'], rare: ['Редкое','#7de0ff'],
    epic: ['Эпическое','#a9a9ff'], legendary: ['Легендарное','#ffe184']
};
const OA_ACH_GROUPS = {"watch": ["Просмотры", "Серии и фильмы засчитываются по правилам XP; каждый эпизод или фильм — один раз.", "просмотров", "oa-play"], "time": ["Время просмотра", "Учитывается время воспроизведения, а не время открытой страницы.", "мин", "oa-clock"], "streak": ["Дни подряд", "Нужен новый зачтённый просмотр каждый день. Граница дня — 00:00 UTC.", "дн.", "oa-achievement"], "season": ["Завершённые сезоны", "Нужны все серии вышедшего сезона и известное число эпизодов.", "сезонов", "oa-achievement"], "level": ["Уровни", "Здесь только значки. Монеты за уровень начисляются отдельно.", "ур.", "oa-achievement"]};
const OA_ACH_ARCHIVE = {"r4": "Перфекционист", "e3": "Модник", "e4": "Фанат"};
const ACHIEVEMENTS = [
    {"id": "c1", "group": "watch", "max": 1, "rarity": "common", "name": "Первый сеанс", "desc": "Засчитать первый просмотр серии или фильма", "xp": 15, "coins": 100},
    {"id": "r1", "group": "watch", "max": 10, "rarity": "rare", "name": "Десятый сеанс", "desc": "Засчитать 10 разных серий или фильмов", "xp": 25, "coins": 300},
    {"id": "e1", "group": "watch", "max": 20, "rarity": "rare", "name": "В ритме сезона", "desc": "Засчитать 20 разных серий или фильмов", "xp": 40, "coins": 600},
    {"id": "watch50", "group": "watch", "max": 50, "rarity": "epic", "name": "Смотрю дальше", "desc": "Засчитать 50 разных серий или фильмов", "xp": 40, "coins": 700},
    {"id": "watch100", "group": "watch", "max": 100, "rarity": "legendary", "name": "Сто историй", "desc": "Засчитать 100 разных серий или фильмов", "xp": 50, "coins": 1200},
    {"id": "c2", "group": "time", "max": 180, "rarity": "common", "name": "Марафонец", "desc": "Набрать 3 часа воспроизведения", "xp": 20, "coins": 100},
    {"id": "time10", "group": "time", "max": 600, "rarity": "rare", "name": "Время на аниме", "desc": "Набрать 10 часов воспроизведения", "xp": 25, "coins": 250},
    {"id": "time30", "group": "time", "max": 1800, "rarity": "epic", "name": "Большой марафон", "desc": "Набрать 30 часов воспроизведения", "xp": 40, "coins": 600},
    {"id": "time100", "group": "time", "max": 6000, "rarity": "legendary", "name": "Сто часов в кадре", "desc": "Набрать 100 часов воспроизведения", "xp": 50, "coins": 1200},
    {"id": "streak3", "group": "streak", "max": 3, "rarity": "common", "name": "Три вечера", "desc": "Засчитать новый просмотр 3 дня подряд", "xp": 15, "coins": 100},
    {"id": "c3", "group": "streak", "max": 7, "rarity": "rare", "name": "Постоянный гость", "desc": "Засчитать новый просмотр 7 дней подряд", "xp": 30, "coins": 200},
    {"id": "streak14", "group": "streak", "max": 14, "rarity": "epic", "name": "Две недели в эфире", "desc": "Засчитать новый просмотр 14 дней подряд", "xp": 40, "coins": 500},
    {"id": "e2", "group": "streak", "max": 30, "rarity": "legendary", "name": "Верный фанат", "desc": "Засчитать новый просмотр 30 дней подряд", "xp": 50, "coins": 1000},
    {"id": "season1", "group": "season", "max": 1, "rarity": "common", "name": "До финальных титров", "desc": "Завершить 1 вышедший сезон", "xp": 20, "coins": 150},
    {"id": "season3", "group": "season", "max": 3, "rarity": "rare", "name": "Один за другим", "desc": "Завершить 3 вышедших сезона", "xp": 30, "coins": 350},
    {"id": "season10", "group": "season", "max": 10, "rarity": "epic", "name": "Хроникёр сезонов", "desc": "Завершить 10 вышедших сезонов", "xp": 50, "coins": 900},
    {"id": "c4", "group": "level", "max": 10, "rarity": "common", "name": "Новичок", "desc": "Достичь 10-го уровня", "xp": 0, "coins": 0},
    {"id": "r2", "group": "level", "max": 20, "rarity": "rare", "name": "Опытный зритель", "desc": "Достичь 20-го уровня", "xp": 0, "coins": 0},
    {"id": "r3", "group": "level", "max": 40, "rarity": "epic", "name": "Знаток", "desc": "Достичь 40-го уровня", "xp": 0, "coins": 0}
];

const LEVEL_TITLES = ["Первый эпизод", "Любопытный зритель", "Случайный странник", "Ученик манги", "Читатель субтитров", "Собиратель тайтлов", "Ночной марафонец", "Ценитель опенингов", "Знаток сейю", "Ловец спойлеров", "Страж таймлайна", "Искатель шедевров", "Коллекционер жанров", "Следопыт сезона", "Архивариус эпизодов", "Пилот меха", "Ученик додзё", "Начинающий маг", "Дух сакуры", "Странник измерений", "Хранитель клинка", "Проводник сюжета", "Алхимик эмоций", "Писец рецензий", "Охотник за онгоингами", "Мастер бинджвотча", "Сэнпай сайта", "Хранитель лора", "Ткач теорий", "Лунный самурай", "Небесный курьер", "Хранитель опенингов", "Повелитель плейлистов", "Критик с катаной", "Мудрец субтитров", "Дубляжный маг", "Страж спойлеров", "Картограф арок", "Коллекционер аватарок", "Ловец редких тайтлов", "Хроникёр сезонов", "Мастер клиффхэнгеров", "Дуэлянт мнений", "Хранитель уютного уголка", "Рыцарь романтики", "Тень сёнэна", "Адепт исэкая", "Архимаг тайтлов", "Небесный отаку", "Странник по мирам", "Хранитель легенд", "Мастер сюжетных поворотов", "Голос фандома", "Судья сезона", "Хранитель аниме-реликвий", "Пилот звёздного поезда", "Лунный библиотекарь", "Самурай субботы", "Повелитель финальных титров", "Искатель скрытых жемчужин", "Маг рекомендаций", "Страж уютных вечеров", "Рыцарь онгоинга", "Дух обсуждений", "Хранитель мемов", "Мастер аниме-детектива", "Небесный критик", "Повелитель сезонных марафонов", "Хранитель канона", "Ткач фанфиков", "Оракул спойлеров", "Лунный сэнпай", "Самурай рейтингов", "Архивариус легенд", "Маг жанров", "Страж ночных просмотров", "Повелитель опенингов", "Хранитель тропов", "Рыцарь вечернего просмотра", "Дух фестиваля", "Мастер эмоциональных качелей", "Следопыт забытых тайтлов", "Хранитель аниме-хроник", "Небесный администратор", "Самурай финального эпизода", "Оракул сезонов", "Повелитель легендарных арок", "Хранитель аниме-вселенной", "Маг идеального топа", "Дух великого марафона", "Рыцарь вечного онгоинга", "Архимаг фандома", "Страж золотой коллекции", "Легенда аниме-сайта", "Небесный хранитель тайтлов", "Великий отаку-владыка", "Хранитель последнего эпизода", "Мастер пересмотров", "Дух аниме-сообщества", "Верховный хранитель сезонов"];

const CACHED_ANIME_LIMIT = 80;

function trimCachedAnime(s) {
    if (!s.cachedAnime) return;
    const keys = Object.keys(s.cachedAnime);
    if (keys.length > CACHED_ANIME_LIMIT) {
        const toRemove = keys.length - CACHED_ANIME_LIMIT;
        for (let i = 0; i < toRemove; i++) delete s.cachedAnime[keys[i]];
    }
}

function getStats() {
    let s;
    try {
        s = MY_ID ? JSON.parse(localStorage.getItem(oaStatsKey())) : null;
    } catch { s = null; }

    if (!s || typeof s !== 'object') {
        s = {
            episodesWatched: 0, minutesWatched: 0, daysStreak: 0, xp: 0, coins: 0,
            active_banner: null, active_banner_url: '', custom_banner_url: '',
            active_title: null, active_effect: null, active_badge: null, active_frame: null,
            lastVisit: new Date().toDateString(), unlockedAchievements: [], favedAnime: [],
            watchedToday: [], cachedAnime: {}, totalMinutesOnSite: 0,
            hasPurchasedBanner: false, _lastAwardedHours: 0, avatar_url: '',
            countedCompletions: []
        };
        if (MY_ID) oaWrite(oaStatsKey(), s);
    }

    if (!Array.isArray(s.unlockedAchievements)) s.unlockedAchievements = [];
    if (!Array.isArray(s.favedAnime)) s.favedAnime = [];
    if (!Array.isArray(s.watchedToday)) s.watchedToday = [];
    if (!Array.isArray(s.countedCompletions)) s.countedCompletions = [];
    if (s.coins === undefined) s.coins = 0;
    if (!s.cachedAnime) s.cachedAnime = {};
    if (s.totalMinutesOnSite === undefined) s.totalMinutesOnSite = 0;
    if (s.hasPurchasedBanner === undefined) s.hasPurchasedBanner = false;
    if (s._lastAwardedHours === undefined) s._lastAwardedHours = 0;
    if (s.custom_banner_url === undefined) s.custom_banner_url = '';
    if (s.active_frame === undefined) s.active_frame = null;

    return s;
}

function saveStats(s) { if (!MY_ID) return; trimCachedAnime(s); oaWrite(oaStatsKey(), s); }

const OA_XP_MILESTONES = [[5,200,'Любитель аниме'],[10,400,'Опытный зритель'],[20,700,'Знаток сезона'],[40,1200,'Мастер марафонов'],[60,1500,'Ветеран OnikaAnime'],[100,2500,'Легенда OnikaAnime']];
const OA_XP_FIELDS = ['xp','coins','episodesWatched','minutesWatched','daysStreak','unlockedAchievements','xpVerified','xpMs','xpFavorites','xpSeasons','xpAchVersion','xpSnapshot'];
function oaStatsKey() { return `onika_stats:${MY_ID}`; }
function oaLevel(xp) {
    const value = Math.floor(Math.max(0, Number(xp) || 0));
    const level = Math.min(999,Math.floor(value/100)+1);
    return {level,progress:level === 999 ? 100 : value%100};
}
function oaLevelReward(level) {
    return level >= 2 && level <= 999 ? 100+(OA_XP_MILESTONES.find(([n]) => n === level)?.[1] || 0) : 0;
}
function oaRank(level, milestoneOnly = false) {
    const rank = OA_XP_MILESTONES.findLast(([n]) => n<=level)?.[2];
    return rank || (milestoneOnly ? '' : LEVEL_TITLES[level-1] || 'Зритель');
}
function oaLevelBadgeSVG(level) {
    const palettes = [
        ['#a78bfa','#6d28d9','#e9d5ff'],
        ['#67e8f9','#2563eb','#dbeafe'],
        ['#c084fc','#7c3aed','#f5d0fe'],
        ['#fbbf24','#b45309','#fef3c7'],
        ['#fb7185','#be123c','#ffe4e6'],
        ['#7dd3fc','#4f46e5','#e0f2fe'],
        ['#5eead4','#0f766e','#ccfbf1'],
        ['#fcd34d','#c2410c','#fff7ed'],
        ['#e879f9','#86198f','#fae8ff'],
        ['#fff1a8','#a16207','#ffffff']
    ];
    const tier = Math.min(9,Math.floor((Math.max(1,Number(level)||1)-1)/10));
    const [light,dark,shine] = palettes[tier];
    const id = 'oa-level-gem-gradient';
    const wings = tier >= 1 ? `
      <path d="M22 28L8 17L13 31L5 38L22 42L27 35Z" fill="${dark}" stroke="${light}" stroke-width="1.5"/>
      <path d="M42 28L56 17L51 31L59 38L42 42L37 35Z" fill="${dark}" stroke="${light}" stroke-width="1.5"/>
      <path d="M20 31L12 25M21 36L12 36M44 31L52 25M43 36L52 36" stroke="${shine}" stroke-width="1.5" stroke-linecap="round"/>
    ` : `
      <path d="M23 30L13 23L17 35L23 40M41 30L51 23L47 35L41 40" fill="none" stroke="${light}" stroke-width="2" stroke-linecap="round"/>
    `;
    const crown = tier >= 3 ? `<path d="M23 19L19 9L28 15L32 5L36 15L45 9L41 20" fill="${light}" stroke="${shine}" stroke-width="1.5" stroke-linejoin="round"/>` : '';
    const orbit = tier >= 5 ? `<ellipse cx="32" cy="32" rx="28" ry="12" transform="rotate(-32 32 32)" fill="none" stroke="${light}" stroke-width="1.3" opacity=".8" stroke-dasharray="3 3"/>` : '';
    const rays = tier >= 7 ? `<g stroke="${shine}" stroke-width="1.7" stroke-linecap="round"><path d="M32 1V6M32 58V63M1 32H6M58 32H63M10 10L14 14M50 50L54 54M54 10L50 14M14 50L10 54"/></g>` : '';
    return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${shine}"/><stop offset=".48" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>
      ${orbit}${rays}${wings}
      <circle cx="32" cy="32" r="22" fill="${dark}" fill-opacity=".22" stroke="${light}" stroke-width="${tier>=2?2.4:1.5}"/>
      ${crown}
      <path d="M32 10L46 27L32 55L18 27Z" fill="url(#${id})" stroke="${shine}" stroke-width="1.7" stroke-linejoin="round"/>
      <path d="M32 10V55L18 27Z" fill="${shine}" fill-opacity=".32"/>
      <path d="M32 10L46 27L32 31Z" fill="#fff" fill-opacity=".42"/>
      <path d="M18 27L32 31L46 27M24 39L32 31L40 39" fill="none" stroke="${shine}" stroke-width="1.1" opacity=".85"/>
      <path class="oa-badge-shine" d="M10 18L12 13L14 18L19 20L14 22L12 27L10 22L5 20Z" fill="${shine}"/>
      <path d="M49 43L50.5 40L52 43L55 44.5L52 46L50.5 49L49 46L46 44.5Z" fill="${shine}" opacity=".9"/>
      ${tier>=9?'<circle cx="32" cy="32" r="29" fill="none" stroke="#fff1a8" stroke-width="1.4" opacity=".9"/>':''}
    </svg>`;
}
function oaRenderXP(stats) {
    const {level,progress} = oaLevel(stats.xp);
    setElText('user-level',level);
    const badge = document.getElementById('user-level-badge');
    if (badge) {
        const tier = Math.min(9,Math.floor((level-1)/10));
        badge.innerHTML = oaLevelBadgeSVG(level);
        badge.dataset.tier = String(tier);
        badge.setAttribute('aria-label',`Значок уровня ${level}, ранг ${tier+1} из 10`);
    }
    setElText('user-xp-current',level===999 ? 'Макс. уровень' : `${progress} / 100 XP`);
    setElWidth('user-xp-bar',`${progress}%`);
    setElText('stat-episodes',stats.episodesWatched || 0);
    setElText('stat-streak',stats.daysStreak || 0);
    const count = new Set(stats.unlockedAchievements).size;
    setElText('stat-achievements',count);
    setElText('shop-coins',stats.coins);
    oaRenderLevelModal(stats);
    if (document.getElementById('screen-achievements')?.classList.contains('active')) renderAchievementsPage();
    if (document.getElementById('screen-level')?.classList.contains('active')) renderLevelPage();
}
function oaApplyXPResult(data, account) {
    if (MY_ID !== account || !data || typeof data !== 'object') return null;
    const row = data.state || data;
    const stats = getStats();
    if (!stats.xpSnapshot || Number(row.rev) >= Number(stats.xpSnapshot.rev)) {
        Object.assign(stats,{xp:row.xp,coins:row.coins,episodesWatched:row.episodes,minutesWatched:row.minutes,
            daysStreak:row.streak,unlockedAchievements:Array.isArray(row.achievements) ? row.achievements : [],
            xpVerified:row.verified,xpMs:row.ms,xpFavorites:row.favorites,xpSeasons:row.seasons,
            xpAchVersion:row.ach_version,xpSnapshot:{rev:row.rev}});
        saveStats(stats);
        oaRenderXP(stats);
    }
    if (data.to_level > data.from_level) showLevelUpPopup(data.to_level,oaRank(data.to_level),data.level_coins);
    const notices = [];
    if (data.episode_xp) notices.push(`Просмотр засчитан: +${data.episode_xp} XP`);
    if (data.day_xp) notices.push(`Первый просмотр дня: +${data.day_xp} XP`);
    if (data.season_xp) notices.push(`Сезон завершён: +${data.season_xp} XP`);
    for (const id of data.new_achievements || []) {
        const a = ACHIEVEMENTS.find(item => item.id===id);
        if (a) {
            const reward = [a.xp && `+${a.xp} XP`,a.coins && `+${a.coins} монет`].filter(Boolean).join(' · ');
            notices.push(`Достижение «${a.name}»${reward ? `: ${reward}` : ''}`);
        }
    }
    if (notices.length) {
        setElText('modal-xp-last',notices.join(' · '));
        if (notices.length <= 2) showToast(notices.join(' · '));
        else if (data.new_achievements?.length) showToast(`Новые достижения: ${data.new_achievements.length} · подробнее в профиле`);
        else showToast(notices.join(' · '));
    }
    return data;
}

async function oaXPCall(name, params) {
    const account = MY_ID;
    if (!account || !supabaseClient) return null;
    const {data,error} = await supabaseClient.rpc(name,params);
    if (error) throw error;
    return oaApplyXPResult(data,account);
}

async function oaSubmitPlayerXP(account, payload) {
    const token = await oaPlayerProgressAccessToken(account);
    if (!token || MY_ID !== account) return null;
    const data = await oaPlayerProgressRequest('player-xp-submit',token,payload);
    return oaApplyXPResult(data,account);
}
const OA_XP_QUEUE_PREFIX = 'onika.xp.batch:';
const oaXPMemory = new Map();
let oaXPFlushing = false;
function oaQueueXP(account,payload) {
    if (!account || MY_ID !== account) return;
    const batch = crypto.randomUUID();
    const key = `${OA_XP_QUEUE_PREFIX}${account}:${batch}`;
    const args = {...payload,p_batch:batch};
    try { localStorage.setItem(key,JSON.stringify(args)); } catch (_) { oaXPMemory.set(key,args); }
    void oaFlushXP();
}
async function oaFlushXP() {
    const account = MY_ID;
    if (!account || !supabaseClient || oaXPFlushing || navigator.onLine === false) return;
    const prefix = `${OA_XP_QUEUE_PREFIX}${account}:`;
    oaXPFlushing = true;
    try {
        const queue = new Set([...Object.keys(localStorage),...oaXPMemory.keys()].filter(key => key.startsWith(prefix)));
        for (const key of queue) {
            if (MY_ID !== account) break;
            const item = oaXPMemory.get(key) || oaRead(key,null);
            if (!item) continue;
            try {
                if (!await oaSubmitPlayerXP(account,item)) break;
            } catch (error) {
                if (error.code === 'rate_limited') {
                    setElText('modal-xp-sync','XP синхронизируется с сервером…');
                    break;
                }
                if (!['invalid_playback','anime_not_found','episode_not_eligible','duration_mismatch'].includes(error.code)) {
                    setElText('modal-xp-sync','XP ждёт синхронизации');
                    break;
                }
                setElText('modal-xp-last','Не удалось подтвердить просмотр');
            }
            localStorage.removeItem(key); oaXPMemory.delete(key);
        }
        if (![...Object.keys(localStorage),...oaXPMemory.keys()].some(key => key.startsWith(prefix))) setElText('modal-xp-sync','');
    } catch (error) { console.warn('XP sync:',error); }
    finally { oaXPFlushing = false; }
}
window.addEventListener('online',() => void oaFlushXP());
setInterval(() => void oaFlushXP(),15000);

let oaLevelPopupTimer;
function showLevelUpPopup(l, r, c) {
    const p = document.getElementById('levelUpPopup');
    if (!p) return;
    document.getElementById('popup-level').textContent = l;
    document.getElementById('popup-rank').textContent = r;
    document.getElementById('popup-coins').textContent = c;
    p.classList.add('show');
    clearTimeout(oaLevelPopupTimer);
    oaLevelPopupTimer = setTimeout(() => p.classList.remove('show'), 4500);
}

function setElText(id, t) { const el = document.getElementById(id); if (el) el.textContent = t; }
function setElWidth(id, w) { const el = document.getElementById(id); if (el) el.style.width = w; }

function oaRenderLevelModal(stats) {
    const {level,progress} = oaLevel(stats.xp);
    setElText('modal-level-num',level);
    setElText('modal-rank',oaRank(level));
    setElWidth('modal-xp-bar',`${progress}%`);
    setElText('modal-xp-cur',level===999 ? 'Достигнут максимальный уровень' : `${progress} / 100 XP`);
    setElText('modal-icon-level',level);
    setElText('modal-next-reward',level===999 ? 'Все уровни открыты' : `Уровень ${level+1} · +${oaLevelReward(level+1)} монет`);
    const milestone = OA_XP_MILESTONES.find(([n]) => n>level);
    setElText('modal-next-milestone',milestone ? `Уровень ${milestone[0]} · ${milestone[2]} · ${100+milestone[1]} монет всего` : 'Все особые звания открыты');
}
function openLevelPage() {
    if (!oaRequireAccount()) return;
    switchTab('level');
}
function openLevelModal() { openLevelPage(); }

let oaLevelPageSync = null;
function renderLevelPage() {
    const root = document.getElementById('screen-level');
    if (!root) return;
    const stats = getStats();
    const {level,progress} = oaLevel(stats.xp);
    const totalXP = Math.max(0,Math.floor(Number(stats.xp)||0));
    const remaining = level===999 ? 0 : 100-progress;
    setElText('oa-level-page-number',level);
    setElText('oa-level-page-rank',oaRank(level));
    setElText('oa-level-page-progress-text',level===999 ? 'Максимальный уровень' : `${progress} / 100 XP`);
    setElText('oa-level-page-total',`Всего опыта: ${totalXP.toLocaleString('ru-RU')} XP`);
    setElText('oa-level-page-left',level===999 ? 'Максимум достигнут' : `Осталось ${remaining} XP`);
    const progressBar=document.getElementById('oa-level-page-progress');
    if(progressBar){progressBar.setAttribute('aria-valuenow',String(progress));progressBar.setAttribute('aria-valuetext',level===999?'Максимальный уровень':`${progress} из 100 XP`);}
    setElWidth('oa-level-page-progress-fill',`${progress}%`);
    const badge=document.getElementById('oa-level-page-badge');
    if(badge) badge.innerHTML=oaLevelBadgeSVG(level);
    const rewardLevel=level+1;
    setElText('oa-level-page-reward-title',level===999?'Все уровни открыты':`Уровень ${rewardLevel} · +${oaLevelReward(rewardLevel)} монет`);
    const milestone=OA_XP_MILESTONES.find(([n])=>n>level);
    setElText('oa-level-page-reward-detail',level===999?'Ты достиг максимального уровня.':milestone&&milestone[0]===rewardLevel?`Особое звание: ${milestone[2]}.`:'Награда начислится автоматически при повышении уровня.');
    setElText('oa-level-page-episodes',Number(stats.episodesWatched)||0);
    setElText('oa-level-page-minutes',Math.floor(Math.max(0,Number(stats.minutesWatched)||0)).toLocaleString('ru-RU'));
    setElText('oa-level-page-streak',Number(stats.daysStreak)||0);
    setElText('oa-level-page-seasons',Number(stats.xpSeasons)||0);
    setElText('oa-level-page-verified',Number(stats.xpVerified)||0);
    setElText('oa-level-page-coins',Number(stats.coins)||0);
    const list=document.getElementById('oa-level-page-milestones');
    if(list) list.innerHTML=OA_XP_MILESTONES.map(([required,bonus,title])=>`<div class="oa-level-milestone-row ${level>=required?'is-reached':''}"><span><b>${title}</b><small>Уровень ${required} · бонус ${bonus.toLocaleString('ru-RU')} монет</small></span><span>${level>=required?'Открыто':'Закрыто'}</span></div>`).join('');
    const sync=oaLevelPageSync?.account===MY_ID?oaLevelPageSync:null;
    setElText('oa-level-page-sync',sync?.message||'Прогресс синхронизируется с аккаунтом.');
}
async function oaRefreshLevelPage() {
    const account=MY_ID;
    if(!account||!supabaseClient||oaLevelPageSync?.pending) return;
    const state={account,pending:true,message:'Обновляем прогресс…'};
    oaLevelPageSync=state;
    renderLevelPage();
    try {
        await oaXPCall('oa_xp_me');
        state.message='Прогресс обновлён.';
    } catch(error) {
        console.warn('Не удалось обновить прогресс уровня:',error);
        state.message='Не удалось обновить данные. Показан последний сохранённый прогресс.';
    } finally {
        state.pending=false;
        if(oaLevelPageSync===state&&MY_ID===account&&document.getElementById('screen-level')?.classList.contains('active')) renderLevelPage();
    }
}

function closeModal(id) { const el = document.getElementById(id); if (el) el.classList.remove('active'); }
function openAchievementsPage() { switchTab('achievements'); }

let oaAchFilter = 'all';
let oaAchSync = null;
function oaAchSetFilter(filter) {
    if (!['all','locked','earned','archive'].includes(filter)) return;
    oaAchFilter = filter;
    renderAchievementsPage();
}
async function oaRefreshAchievements() {
    const account = MY_ID;
    if (!account || !supabaseClient || (oaAchSync?.account === account && oaAchSync.pending)) return;
    const sync = {account,pending:true,message:'Синхронизация…'};
    oaAchSync = sync;
    renderAchievementsPage();
    try {
        const result = await oaXPCall('oa_xp_refresh');
        sync.message = result?.state?.ach_version === 3 ? '' : 'Новые правила пока недоступны. Обновите страницу позже.';
    } catch {
        sync.message = 'Не удалось обновить данные. Показан последний сохранённый прогресс.';
    } finally {
        sync.pending = false;
        if (oaAchSync === sync && MY_ID === account) renderAchievementsPage();
    }
}
function oaAchValue(s,a) {
    const metrics = {
        watch:s.xpVerified, time:Math.floor((s.xpMs || 0)/60000),
        streak:s.daysStreak, season:s.xpSeasons, level:oaLevel(s.xp).level
    };
    return Math.min(a.max,Math.max(0,Math.floor(Number(metrics[a.group]) || 0)));
}
function oaAchIcon(id) {
    return `<svg class="icon-inline" aria-hidden="true"><use href="#${id}"></use></svg>`;
}
function renderAchievementsPage() {
    const s = getStats();
    const c = document.getElementById('achievements-list-container');
    if (!c) return;
    const ids = new Set(s.unlockedAchievements);
    const count = ACHIEVEMENTS.filter(a => ids.has(a.id)).length;
    const pct = Math.round(100*count/ACHIEVEMENTS.length);
    const archived = Object.entries(OA_ACH_ARCHIVE).filter(([id]) => ids.has(id));
    setElText('page-ach-earned',count);
    setElText('page-ach-total',ACHIEVEMENTS.length);
    setElText('oa-ach-percent',`${pct}%`);
    setElText('oa-ach-archive-count',archived.length);
    const overall = document.getElementById('oa-ach-overall');
    if (overall) { overall.max = ACHIEVEMENTS.length; overall.value = count; }
    const sync = oaAchSync?.account === MY_ID ? oaAchSync : null;
    setElText('oa-ach-sync',!MY_ID ? 'Войдите, чтобы сохранять прогресс.' : sync?.message || (s.xpAchVersion !== 3 ? 'Новые правила ещё не синхронизированы.' : ''));
    const refresh = document.getElementById('oa-ach-refresh');
    if (refresh) { refresh.hidden = !MY_ID; refresh.disabled = !!sync?.pending; }
    document.querySelectorAll('#oa-ach-filters button').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.filter === oaAchFilter)));
    if (oaAchFilter === 'archive') {
        c.innerHTML = '<p class="oa-ach-note">Эти значки больше не выдаются. Ранее открытые значки и награды сохраняются.</p>'
          + (archived.length ? archived.map(([,name]) => `<article class="oa-ach-tile is-earned"><span class="oa-ach-icon">${oaAchIcon('oa-achievement')}</span><div class="oa-ach-body"><h3>${escapeHTML(name)}</h3><p>Открыто в прежней системе</p></div></article>`).join('') : '<p class="oa-ach-empty">Архивных значков пока нет.</p>');
        return;
    }
    const sections = [];
    for (const [group,[name,hint,unit,icon]] of Object.entries(OA_ACH_GROUPS)) {
        const list = ACHIEVEMENTS.filter(a => a.group === group);
        const done = list.filter(a => ids.has(a.id)).length;
        const visible = list.filter(a => oaAchFilter === 'all' || (oaAchFilter === 'earned' ? ids.has(a.id) : !ids.has(a.id)));
        if (!visible.length) continue;
        const items = visible.map(a => {
            const unlocked = ids.has(a.id);
            const value = oaAchValue(s,a);
            const known = s.xpAchVersion === 3 || a.group === 'level';
            const [rarity,color] = OA_ACH_RARITY[a.rarity];
            const reward = [a.xp && `+${a.xp} XP`,a.coins && `+${a.coins} монет`].filter(Boolean).join(' · ') || 'Значок';
            const n = x => x.toLocaleString('ru-RU');
            return `<article class="oa-ach-tile${unlocked ? ' is-earned' : ''}" style="--ach-accent:${color}">
                <span class="oa-ach-icon">${oaAchIcon(icon)}</span>
                <div class="oa-ach-body"><h3>${escapeHTML(a.name)}</h3><p>${escapeHTML(a.desc)}</p>
                <div class="oa-ach-meta"><span>${rarity}</span><span>${reward}</span></div>
                ${unlocked ? '<div class="oa-ach-complete">✓ Открыто</div>' : known ? `<div class="oa-ach-track"><progress max="${a.max}" value="${value}" aria-label="Прогресс: ${escapeHTML(a.name)}"></progress><span>${n(value)} / ${n(a.max)} ${unit}</span></div>` : '<p>Данные ещё не загружены</p>'}</div>
            </article>`;
        }).join('');
        sections.push(`<section class="oa-ach-group"><div class="oa-ach-group-head"><h2>${name}</h2><span>${done} / ${list.length}</span></div><p class="oa-ach-note">${hint}</p>${items}</section>`);
    }
    c.innerHTML = sections.join('') || `<p class="oa-ach-empty">${oaAchFilter === 'earned' ? 'Активные достижения пока не открыты.' : 'Все активные достижения открыты!'}</p>`;
}

// ==========================================
// 15. ИНИЦИАЛИЗАЦИЯ
// ==========================================

let oaAccountRefreshAt = 0;
let oaAccountRefreshPromise = null;

async function oaRefreshActiveAccountScreen() {
    const account = MY_ID;
    if (!account || !supabaseClient || document.hidden) return;
    const screen = document.querySelector('.screen.active')?.id;
    if (screen !== 'screen-profile' && screen !== 'screen-my') return;

    // Coalesce pageshow + visibilitychange and avoid hammering the API on tab switches.
    if (oaAccountRefreshPromise) return oaAccountRefreshPromise;
    if (Date.now() - oaAccountRefreshAt < 1200) return;
    oaAccountRefreshAt = Date.now();

    const refresh = (async () => {
        if (screen === 'screen-profile') {
            await loadProfileData();
        } else {
            await renderMyList();
        }
    })();
    oaAccountRefreshPromise = refresh;
    try {
        await refresh;
    } catch (error) {
        console.warn('Не удалось обновить данные аккаунта:', error);
    } finally {
        if (oaAccountRefreshPromise === refresh) oaAccountRefreshPromise = null;
    }
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopSlideShow();
    else {
        checkUpcomingReminderDates();
        if (document.getElementById('screen-home')?.classList.contains('active')) startSlideShow();
        void oaRefreshActiveAccountScreen();
    }
});
window.addEventListener('pageshow', () => void oaRefreshActiveAccountScreen());
setInterval(checkUpcomingReminderDates, 60000);

document.addEventListener('DOMContentLoaded', () => {
    const launch = (label, task) => Promise.resolve().then(task).catch(error => {
        console.error(label, error);
    });
    const home = launch('Не удалось загрузить главную', loadHomePage);
    const timer = setTimeout(hidePreloader, 2500);
    home.finally(() => { clearTimeout(timer); hidePreloader(); });
    launch('Не удалось загрузить продолжение просмотра', oaRenderContinueHome);
    launch('Не удалось загрузить уведомления', () => {
        renderNotificationPanel();
        updateHeroNotificationCount();
        checkUpcomingReminderDates();
    });
    launch('Не удалось проверить авторизацию', initAuth);
});
