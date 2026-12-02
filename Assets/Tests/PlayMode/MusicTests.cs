using System.Collections;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace DodgeLine.Tests
{
    public sealed class MusicTests
    {
        private bool hadPreference;
        private int originalPreference;

        [SetUp]
        public void PreservePreference()
        {
            hadPreference = PlayerPrefs.HasKey(BackgroundMusic.MuteKey);
            originalPreference = PlayerPrefs.GetInt(BackgroundMusic.MuteKey);
        }

        [UnityTearDown]
        public IEnumerator RestorePreference()
        {
            Time.timeScale = 1;
            if (BackgroundMusic.Instance != null) BackgroundMusic.Instance.SetMuted(originalPreference != 0);
            if (!hadPreference) PlayerPrefs.DeleteKey(BackgroundMusic.MuteKey);
            PlayerPrefs.Save();
            yield return SceneManager.LoadSceneAsync("MainMenu");
        }

        [UnityTest]
        public IEnumerator RealTrackStreamsAndPersistsAcrossMenuPauseRetryAndStages()
        {
            yield return SceneManager.LoadSceneAsync("MainMenu");
            var music = BackgroundMusic.Instance;
            Assert.That(music, Is.Not.Null);
            var source = music.GetComponent<AudioSource>();
            float deadline = Time.realtimeSinceStartup + 20;
            while (source.clip == null && Time.realtimeSinceStartup < deadline) yield return null;
            Assert.That(source.clip, Is.Not.Null, "The supplied music must load in the real player.");
            Assert.That(source.clip.length, Is.InRange(1195f, 1198f));
            // DownloadHandler-created clips do not expose the importer's loadType reliably.
            // Check the actual clip allocation instead of serialized importer metadata.
            long clipBytes = UnityEngine.Profiling.Profiler.GetRuntimeMemorySizeLong(source.clip);
            TestContext.WriteLine($"Native clip allocation: {clipBytes} bytes; reported load type {source.clip.loadType}.");
            Assert.That(clipBytes, Is.LessThan(64L * 1024 * 1024), "The long track must not allocate a fully decoded PCM buffer.");
            Assert.That(source.loop, Is.True);
            Assert.That(source.spatialBlend, Is.Zero);
            Assert.That(source.volume, Is.EqualTo(BackgroundMusic.DefaultVolume));
            yield return null;
            Assert.That(source.isPlaying, Is.True);
            var originalClip = source.clip;
            foreach (string scene in new[] { "Level1", "Level2", "Level2", "MainMenu" })
            {
                yield return SceneManager.LoadSceneAsync(scene);
                Assert.That(BackgroundMusic.Instance, Is.SameAs(music));
                Assert.That(Object.FindObjectsByType<BackgroundMusic>().Length, Is.EqualTo(1));
                Assert.That(Object.FindObjectsByType<AudioListener>().Length, Is.EqualTo(1));
                Assert.That(source.clip, Is.SameAs(originalClip));
                Assert.That(source.isPlaying, Is.True);
            }
            music.SetMuted(true);
            Assert.That(source.mute, Is.True);
            Assert.That(PlayerPrefs.GetInt(BackgroundMusic.MuteKey), Is.EqualTo(1));
            yield return SceneManager.LoadSceneAsync("Level1");
            Assert.That(source.mute, Is.True);
            music.SetMuted(false);
            Assert.That(source.mute, Is.False);
            var game = Object.FindAnyObjectByType<GameManager>();
            game.SetPaused(true);
            int samples = source.timeSamples;
            yield return new WaitForSecondsRealtime(1);
            Assert.That(source.isPlaying, Is.True, "Game pause should leave background music playing.");
            Assert.That(source.timeSamples, Is.GreaterThan(samples), "The actual decoder should advance while gameplay is paused.");
            game.SetPaused(false);
            int beforeRestart = source.timeSamples;
            game.Restart();
            yield return null; yield return null;
            Assert.That(BackgroundMusic.Instance, Is.SameAs(music));
            Assert.That(source.timeSamples, Is.GreaterThanOrEqualTo(beforeRestart));
            TestContext.WriteLine($"Native music: {source.clip.length:F2}s, {source.clip.loadType}, sample cursor {source.timeSamples}.");
        }
    }
}
