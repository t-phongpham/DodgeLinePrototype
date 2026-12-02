# Background music

- Original supplied by the project owner: `Music/videoplayback.m4a` (AAC stereo, 44.1 kHz, approximately 19:56).
- Playback copy: `Assets/StreamingAssets/Audio/CampaignTheme.ogg` (Vorbis quality 4, stereo, 44.1 kHz). The full recording is retained; no trimming, normalization or change of tempo was applied. The original M4A is preserved.
- Conversion used FFmpeg/libvorbis. FFmpeg was downloaded only into ignored `TestResults/Audio-2026-12-02/python`; it is not a Unity dependency or distributed with the game.

`BackgroundMusic` creates one persistent music player automatically. Windows/Editor use a streamed Unity AudioClip and a 2D AudioSource at 35% volume. Web uses one HTML audio element so the browser can stream the long file instead of creating a decoded buffer for the full recording. Web playback starts after a user interaction when autoplay is restricted. Menu, levels, pause, results and retry share the same playback position; the track repeats at the end. **Music: On/Off** is available in the menu and HUD, and the preference is saved locally. Muting does not reset playback. Quitting Web releases the HTML player as well as Unity.

To replace the music, supply an Ogg Vorbis file at the same StreamingAssets path and rebuild. To change initial volume, edit `BackgroundMusic.DefaultVolume`; existing mute preferences remain. No scene regeneration or manual AudioSource wiring is needed.

Reference: [Unity Web audio and browser autoplay](https://docs.unity.com/en-us/engine/6000.6/manual/platform-specific/webgl/develop/audio), [Unity streamed audio requests](https://docs.unity3d.com/6000.0/Documentation/ScriptReference/Networking.DownloadHandlerAudioClip-streamAudio.html).

The recording's title, composer, original URL and license have not been supplied. This integration does not assert authorship or establish redistribution rights. Add the actual attribution/license here when those details are available.
