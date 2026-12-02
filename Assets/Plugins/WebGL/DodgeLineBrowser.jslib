mergeInto(LibraryManager.library, {
  DodgeLine_RequestQuit: function () {
    window.dodgeLineRequestQuit();
  },
  DodgeLine_StartMusic: function (url, volume, muted) {
    window.dodgeLineStartMusic(UTF8ToString(url), volume, muted);
  },
  DodgeLine_MuteMusic: function (muted) {
    window.dodgeLineMuteMusic(muted);
  },
  DodgeLine_StopMusic: function () {
    window.dodgeLineStopMusic();
  }
});
