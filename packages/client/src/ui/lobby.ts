import {
  AVATAR_IDS,
  AVATARS,
  TUNING,
  type AvatarId,
  type LobbyStateMsg,
  type MatchEndMsg,
} from '@spycraft/shared';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

export interface StartScreenHandlers {
  onCreate(avatar: AvatarId, solo: boolean, timerMinutes: number): void;
  onJoin(code: string, avatar: AvatarId): void;
}

/** Title screen: pick an avatar, then create, practise solo, or join by code. */
export function startScreen(
  root: HTMLElement,
  presetCode: string,
  h: StartScreenHandlers,
): (err: string) => void {
  let avatar: AvatarId = 'walther';
  const avatarButtons = AVATAR_IDS.map((id) => {
    const b = el('button', { textContent: AVATARS[id].name, id: `avatar-${id}` });
    b.addEventListener('click', () => {
      avatar = id;
      for (const x of avatarButtons) x.classList.toggle('selected', x === b);
    });
    return b;
  });
  avatarButtons[0]?.classList.add('selected');

  const code = el('input', {
    id: 'join-code',
    placeholder: 'CODE',
    maxLength: 4,
    value: presetCode,
  });
  const join = el('button', { id: 'join', textContent: 'Join' });
  const create = el('button', { id: 'create', textContent: 'Create match' });
  const solo = el('button', { id: 'solo', textContent: 'Solo practice' });
  const error = el('div', { className: 'error', id: 'error' });
  const timer = el(
    'select',
    { id: 'timer' },
    ...TUNING.win.timerChoices.map((m) =>
      el('option', { value: String(m), textContent: m ? `${m} min timer` : 'No timer' }),
    ),
  );

  join.addEventListener('click', () => {
    if (code.value.trim()) h.onJoin(code.value.trim().toUpperCase(), avatar);
  });
  code.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join.click();
  });
  create.addEventListener('click', () => h.onCreate(avatar, false, Number(timer.value)));
  solo.addEventListener('click', () => h.onCreate(avatar, true, Number(timer.value)));

  root.replaceChildren(
    el(
      'div',
      { className: 'panel' },
      el('h1', { textContent: 'SPYCRAFT 101' }),
      el('p', { className: 'sub', textContent: 'Choose your spy' }),
      el('div', { className: 'row' }, ...avatarButtons),
      presetCode
        ? el('div', { className: 'row' }, code, join)
        : el('div', { className: 'row' }, create, solo),
      presetCode
        ? el('div', { className: 'row' }, create, solo, timer)
        : el('div', { className: 'row' }, code, join),
      presetCode ? '' : el('div', { className: 'row' }, timer),
      error,
    ),
  );
  return (msg) => {
    error.textContent = msg;
  };
}

/** Waiting room: shows the code and share link, players, and a ready button. */
export function waitingRoom(
  root: HTMLElement,
  state: LobbyStateMsg,
  myId: string,
  onReady: () => void,
): void {
  const link = `${location.origin}/?m=${state.code}`;
  const me = state.players.find((p) => p.id === myId);
  const ready = el('button', {
    id: 'ready',
    textContent: me?.ready ? 'Waiting…' : 'Ready',
    disabled: !!me?.ready,
  });
  ready.addEventListener('click', onReady);
  const copy = el('button', { textContent: 'Copy link' });
  copy.addEventListener('click', () => {
    void navigator.clipboard?.writeText(link).then(() => (copy.textContent = 'Copied'));
  });
  const players = el(
    'ul',
    { className: 'players' },
    ...state.players.map((p) =>
      el(
        'li',
        {},
        `${AVATARS[p.avatar].name}${p.id === myId ? ' (you)' : ''}: ${p.ready ? 'ready' : 'not ready'}`,
      ),
    ),
  );
  const max = TUNING.lobby.maxPlayers;
  const need = state.solo
    ? ''
    : state.players.length < TUNING.lobby.minPlayers
      ? `Waiting for another spy to join (up to ${max})…`
      : `${state.players.length} of up to ${max} spies. Starts when everyone is ready; more can join during the match.`;
  root.replaceChildren(
    el(
      'div',
      { className: 'panel' },
      el('p', { className: 'sub', textContent: state.solo ? 'Solo practice' : 'Match code' }),
      el('div', { className: 'code', id: 'match-code', textContent: state.code }),
      state.solo ? '' : el('div', { className: 'row' }, el('span', { textContent: link }), copy),
      players,
      el('p', {
        className: 'sub',
        textContent: state.timerMinutes ? `${state.timerMinutes} minute timer` : 'No timer',
      }),
      el('p', { className: 'sub', textContent: need }),
      ready,
    ),
  );
}

/** End of match: who won, the mcguffin count, and a rematch button. */
export function endScreen(
  root: HTMLElement,
  end: MatchEndMsg,
  myId: string,
  solo: boolean,
  onRematch: () => void,
): void {
  const winner = end.scores.find((s) => s.id === end.winner);
  const title =
    end.winner === null ? 'Draw' : end.winner === myId ? 'Mission accomplished' : 'Mission failed';
  const how =
    end.reason === 'escaped'
      ? end.winner === myId
        ? 'You escaped in the helicopter with all four mcguffins.'
        : `${winner ? AVATARS[winner.avatar].name : 'Another spy'} escaped in the helicopter.`
      : 'Time ran out. Most mcguffins wins.';
  const asked = end.rematch.includes(myId);
  const theyAsked = end.rematch.some((id) => id !== myId);
  const waiting = end.scores.length - end.rematch.length;
  const button = el('button', {
    id: 'rematch',
    textContent: asked
      ? `Waiting for ${waiting} more spy${waiting === 1 ? '' : 's'}…`
      : theyAsked
        ? 'Accept rematch'
        : 'Rematch',
    disabled: asked,
  });
  button.addEventListener('click', onRematch);
  const scores = end.scores.map((s) =>
    el(
      'li',
      {},
      `${AVATARS[s.avatar].name}${s.id === myId ? ' (you)' : ''}: ${s.mcguffins} mcguffin${s.mcguffins === 1 ? '' : 's'}`,
    ),
  );
  root.replaceChildren(
    el(
      'div',
      { className: 'panel', id: 'end' },
      el('h1', { textContent: title }),
      el('p', { textContent: how }),
      el('ul', { className: 'players' }, ...scores),
      solo || !theyAsked || asked
        ? ''
        : el('p', {
            className: 'sub',
            textContent: `${end.rematch.length} spy${end.rematch.length === 1 ? ' wants' : 's want'} a rematch.`,
          }),
      button,
    ),
  );
}

export function buildStamp(build: string): HTMLElement {
  return el('div', { className: 'build', id: 'build', textContent: `build ${build}` });
}
