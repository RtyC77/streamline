const hint = document.querySelector('#hint');
const sources = document.querySelector('#sources');
const audio = document.querySelector('#audio');
const cancel = document.querySelector('#cancel');

cancel.addEventListener('click', () => window.picker.choose(null, false));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') window.picker.choose(null, false);
});

window.picker.load((items, modes) => {
  hint.textContent = modes.isolated
    ? 'O áudio virá do aplicativo da janela escolhida.'
    : 'Escolha uma janela ou um monitor.';
  document.querySelector('#audio-label').hidden = !modes.systemAudio || !items.length;
  if (!items.length) {
    sources.textContent = 'Nenhuma fonte disponível. Abra a janela que deseja compartilhar e tente novamente.';
    cancel.focus();
    return;
  }
  for (const source of items) {
    const button = document.createElement('button');
    button.type = 'button';
    const image = document.createElement('img');
    image.src = source.image;
    image.alt = '';
    const name = document.createElement('span');
    name.textContent = source.id.startsWith('screen:') ? `Monitor · ${source.name}` : source.name || 'Janela sem título';
    button.append(image, name);
    button.addEventListener('click', () => window.picker.choose(source.id, audio.checked));
    sources.append(button);
  }
  sources.firstElementChild.focus();
});
