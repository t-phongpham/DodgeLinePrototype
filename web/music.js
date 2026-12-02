// A single HTML media element streams the long music track without a full Web Audio decode.
(() => {
  let audio;
  let stopped = false;
  const tryPlay = () => {
    if (!audio || stopped || !audio.paused || audio.error) return;
    audio.play().catch(error => {
      // Autoplay can be denied before the first user gesture. Retry on interaction.
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError')
        console.warn('Music playback unavailable:', error.message);
    });
  };
  const gesture = event => {
    const canvas = document.getElementById('unity-canvas');
    if (event.target === canvas || (event.type === 'keydown' && document.activeElement === canvas)) tryPlay();
  };
  window.dodgeLineStartMusic = (url, volume, muted) => {
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'dodge-line-music';
      audio.preload = 'metadata';
      audio.loop = true;
      audio.src = url;
      audio.addEventListener('error', () => console.warn('Music file could not be played.'));
      document.body.appendChild(audio);
      window.addEventListener('pointerdown', gesture, true);
      window.addEventListener('keydown', gesture, true);
    }
    stopped = false;
    audio.volume = volume;
    audio.muted = !!muted;
    tryPlay();
  };
  window.dodgeLineMuteMusic = muted => { if (audio) audio.muted = !!muted; };
  window.dodgeLineStopMusic = () => {
    stopped = true;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio.remove();
      audio = null;
    }
    window.removeEventListener('pointerdown', gesture, true);
    window.removeEventListener('keydown', gesture, true);
  };
  window.addEventListener('pagehide', () => { if (audio) audio.pause(); });
  window.addEventListener('pageshow', tryPlay);
})();
