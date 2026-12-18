// entrada.js: página de entrada (pública). Só faz login com senha e código do autenticador.
// O código do painel não fica aqui: vem do bucket privado depois do segundo fator.
'use strict';

const SUPABASE_URL = 'https://rmjlqngrfgorhcwaarou.supabase.co';
const SUPABASE_KEY = 'sb_publishable_40GwhQx8DvW6QF99Yt0xhQ_VpGQc5an'; // chave pública; o acesso depende do login e das regras do banco
const DOMINIO = 'acesso.cnfpresiddata.local';
const BUCKET = 'acesso';
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storage: window.sessionStorage }
});
const raiz = document.getElementById('raiz');
const NEGADO = 'Acesso não autorizado.';

function h(tag, attrs, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) e.append(f instanceof Node ? f : String(f));
  return e;
}
const tela = (...f) => raiz.replaceChildren(h('div', { class: 'tela' }, ...f));

async function sair(msg) {
  await sb.auth.signOut().catch(() => {});
  sessionStorage.clear();
  if (msg) sessionStorage.setItem('aviso', msg);
  location.reload();   // recarrega: o código do painel sai da memória
}

function telaLogin() {
  const aviso = sessionStorage.getItem('aviso') || ''; sessionStorage.removeItem('aviso');
  const msgEl = h('p', { class: 'msg', role: 'alert' }, aviso);
  const u = h('input', { name: 'username', autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const s = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const bt = h('button', { class: 'bt', type: 'submit' }, 'Entrar');
  tela(h('form', { class: 'cx', onsubmit: async e => {
    e.preventDefault(); bt.disabled = true; msgEl.textContent = '';
    const usuario = u.value.trim().toLowerCase().replace(/@.*$/, '');
    const { error } = await sb.auth.signInWithPassword({ email: `${usuario}@${DOMINIO}`, password: s.value });
    s.value = '';
    if (error) { bt.disabled = false; msgEl.textContent = /invalid/i.test(error.message) ? 'Usuário ou senha incorretos.' : 'Tente de novo em instantes.'; return; }
    segundoFator();
  } }, h('h1', {}, 'Acesso'), h('label', {}, 'Usuário', u), h('label', {}, 'Senha', s), bt, msgEl));
  u.focus();
}

async function segundoFator() {
  try {
    const { data: nivel } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (nivel && nivel.currentLevel === 'aal2') return carregar();
    const { data: fatores, error } = await sb.auth.mfa.listFactors();
    if (error) throw error;
    const totp = (fatores.totp || []).find(f => f.status === 'verified');
    if (totp) return telaCodigo(totp.id, null);
    for (const f of (fatores.all || []).filter(f => f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data: novo, error: e2 } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Acesso' });
    if (e2) throw e2;
    telaCodigo(novo.id, novo.totp);
  } catch (e) { sair(NEGADO); }
}

function telaCodigo(factorId, cadastro) {
  const msgEl = h('p', { class: 'msg', role: 'alert' });
  const c = h('input', { inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '[0-9]{6}', maxlength: '6', required: true });
  const bt = h('button', { class: 'bt', type: 'submit' }, 'Confirmar');
  tela(h('form', { class: 'cx', onsubmit: async e => {
    e.preventDefault(); bt.disabled = true; msgEl.textContent = '';
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: c.value.trim() });
    if (error) { bt.disabled = false; c.value = ''; msgEl.textContent = 'Código incorreto.'; return; }
    carregar();
  } },
    h('h1', {}, 'Código'),
    cadastro ? [
      h('p', { class: 'sub' }, 'Leia o código QR com o aplicativo autenticador do celular (Google ou Microsoft Authenticator).'),
      h('img', { class: 'qr', src: cadastro.qr_code, alt: 'Código QR' }),
      h('p', { class: 'sub' }, 'Ou digite esta chave no aplicativo:'),
      h('p', { class: 'segredo' }, cadastro.secret)
    ] : null,
    h('label', {}, 'Código de 6 números', c), bt, msgEl,
    h('button', { class: 'bt2', type: 'button', onclick: () => sair() }, 'Voltar')));
  c.focus();
}

// Baixa o painel do bucket privado; sem perfil e segundo fator o banco não entrega nada
async function carregar() {
  tela(h('p', { class: 'carregando' }, 'Carregando...'));
  try {
    const baixar = async nome => {
      const { data, error } = await sb.storage.from(BUCKET).download(nome);
      if (error || !data) throw error || new Error('vazio');
      return URL.createObjectURL(new Blob([await data.text()], { type: nome.endsWith('.css') ? 'text/css' : 'text/javascript' }));
    };
    const [css, js] = await Promise.all([baixar('p.css'), baixar('p.js')]);
    window.__acesso = { sb, sair };
    document.head.append(h('link', { rel: 'stylesheet', href: css }));
    document.body.append(h('script', { src: js }));
  } catch (e) { sair(NEGADO); }
}

sb.auth.getSession().then(({ data }) => data.session ? segundoFator() : telaLogin());
