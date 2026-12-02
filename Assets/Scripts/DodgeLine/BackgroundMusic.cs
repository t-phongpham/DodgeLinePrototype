using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

namespace DodgeLine
{
    // One player survives menu, retry and stage transitions. The long track stays streamed.
    [DisallowMultipleComponent]
    public sealed class BackgroundMusic : MonoBehaviour
    {
        public const string RelativePath = "Audio/CampaignTheme.ogg";
        public const string MuteKey = "DodgeLine.Audio.MusicMuted.v1";
        public const float DefaultVolume = .35f;
        public static BackgroundMusic Instance { get; private set; }
        public bool Muted { get; private set; }
#if !UNITY_WEBGL || UNITY_EDITOR
        private AudioSource source;
        private AudioClip clip;
#endif

#if UNITY_WEBGL && !UNITY_EDITOR
        [System.Runtime.InteropServices.DllImport("__Internal")]
        private static extern void DodgeLine_StartMusic(string url, float volume, int muted);
        [System.Runtime.InteropServices.DllImport("__Internal")]
        private static extern void DodgeLine_MuteMusic(int muted);
        [System.Runtime.InteropServices.DllImport("__Internal")]
        private static extern void DodgeLine_StopMusic();
#endif

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        private static void ResetStatics() { Instance = null; }

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSceneLoad)]
        private static void Bootstrap()
        {
            if (Instance == null) new GameObject("Background music").AddComponent<BackgroundMusic>();
        }

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);
            Muted = PlayerPrefs.GetInt(MuteKey, 0) != 0;
#if UNITY_WEBGL && !UNITY_EDITOR
            // HTML audio streams rather than decoding this 20-minute track into a Web Audio buffer.
            DodgeLine_StartMusic(Application.streamingAssetsPath + "/" + RelativePath, DefaultVolume, Muted ? 1 : 0);
#else
            gameObject.AddComponent<AudioListener>(); // Saved game scenes have no listeners.
            source = gameObject.AddComponent<AudioSource>();
            source.playOnAwake = false;
            source.loop = true;
            source.spatialBlend = 0;
            source.volume = DefaultVolume;
            source.mute = Muted;
            StartCoroutine(LoadNativeTrack());
#endif
        }

#if !UNITY_WEBGL || UNITY_EDITOR
        private IEnumerator LoadNativeTrack()
        {
            string url = new Uri(System.IO.Path.Combine(Application.streamingAssetsPath, RelativePath)).AbsoluteUri;
            using (var request = UnityWebRequestMultimedia.GetAudioClip(url, AudioType.OGGVORBIS))
            {
                ((DownloadHandlerAudioClip)request.downloadHandler).streamAudio = true;
                yield return request.SendWebRequest();
                if (request.result != UnityWebRequest.Result.Success)
                {
                    Debug.LogWarning("Background music could not be loaded: " + request.error);
                    yield break;
                }
                clip = DownloadHandlerAudioClip.GetContent(request);
            }
            if (clip == null) yield break;
            source.clip = clip;
            source.Play();
        }
#endif

        public void SetMuted(bool muted)
        {
            Muted = muted;
            PlayerPrefs.SetInt(MuteKey, muted ? 1 : 0);
            PlayerPrefs.Save();
#if UNITY_WEBGL && !UNITY_EDITOR
            DodgeLine_MuteMusic(muted ? 1 : 0);
#else
            if (source != null) source.mute = muted;
#endif
        }

        private void OnDestroy()
        {
            if (Instance != this) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            DodgeLine_StopMusic();
#else
            if (source != null) source.Stop();
            if (clip != null) Destroy(clip);
#endif
            Instance = null;
        }
    }
}
