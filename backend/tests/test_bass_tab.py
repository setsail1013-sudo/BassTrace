"""Explicit, local TAB preview should never modify a user's performance score."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from backend import storage
from backend.main import app
from backend.models import Project, Stem


class BassTabTests(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        patcher = patch.object(storage, "DATA_ROOT", Path(root.name))
        patcher.start()
        self.addCleanup(patcher.stop)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.pid = "11c66a63-9ef4-46af-a9a4-35e9d4d458ee"
        self.folder = storage.project_dir(self.pid)
        self.folder.mkdir(parents=True)
        self.rate = 11025
        self.url = "/api/projects/" + self.pid + "/tab/preview"

    def seed(self, pitches, source="original", stem="bass.wav"):
        samples = np.zeros(len(pitches)*self.rate)
        for i, midi in enumerate(pitches):
            if midi is not None:
                f = 440 * 2 ** ((midi-69)/12)
                times = np.arange(round(.6*self.rate))/self.rate
                start = round((i+.2)*self.rate)
                samples[start:start+len(times)] = .25 * np.sin(2*np.pi*f*times)
        sf.write(self.folder/"original.wav", samples if source=="uploaded_bass" else np.zeros_like(samples), self.rate)
        stems = []
        if stem:
            if stem != "original.wav":
                sf.write(self.folder/stem, samples, self.rate)
            stems.append(Stem(id="bass", name="贝斯", url=f"/media/{self.pid}/{stem}", available=True))
        storage.save(Project(id=self.pid, title="测试", duration=len(pitches), audioSource=source, stems=stems))

    def test_frets_match_recorded_pitches_and_do_not_modify_score(self):
        pitches = [28, 29, 33, 38, 43, 43, None, 47]
        self.seed(pitches)
        before = storage.load(self.pid)
        response = self.client.post(self.url)
        self.assertEqual(response.status_code, 200, response.text)
        notes = response.json()
        self.assertEqual([n["midi"] for n in notes], [m for m in pitches if m is not None])
        for note, i in zip(notes, [0, 1, 2, 3, 4, 5, 7]):
            self.assertEqual([43, 38, 33, 28][note["string"]-1]+note["fret"], note["midi"])
            self.assertAlmostEqual(note["start"], i+.2, delta=.05)
        self.assertEqual(storage.load(self.pid), before)

    def test_explicit_bass_file_supported_and_silence_stays_empty(self):
        self.seed([33], "uploaded_bass", None)
        self.assertEqual(self.client.post(self.url).json()[0]["midi"], 33)
        self.seed([None], "uploaded_bass", None)
        self.assertEqual(self.client.post(self.url).json(), [])

    def test_full_mix_cannot_substitute_for_a_missing_bass(self):
        for stem in (None, "original.wav"):
            self.seed([33], stem=stem)
            self.assertEqual(self.client.post(self.url).status_code, 422)
        self.seed([28])
        (self.folder/"bass.wav").write_bytes(b"invalid")
        self.assertEqual(self.client.post(self.url).status_code, 422)
