"""Rules for the guitar-chart layer. These tests do not measure OCR or alignment accuracy."""
import json
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend import storage
from backend.chord_chart import (
    CANNOT_MATCH,
    COLLISION_WARNING,
    ESTIMATED_TIMING,
    PARTIAL_WARNING,
    Glyph,
    IMPORT_NOTE,
    NO_CHORDS,
    NO_LYRIC_CONFIRM,
    NO_LYRICS,
    REPEAT_WARNING,
    UNTIMED_GRID,
    WRONG_SONG,
    glyphs_to_candidates,
    layout_items,
)
from backend.chord_pdf import extract_glyphs, parse_tesseract_tsv
from backend.main import app
from backend.models import (
    BassEvent, Chord, GuitarChord, Lyric, ManualFill, ManualFillNote, Marker, Note, Project,
)
from backend.timeline import beat_to_time


PROJECT_ID = "c0ffee00-71cc-4b5a-bf3c-a1dc2b9cb9ca"
LYRICS = (
    ("L1", "该怎么去形容你", 10, 14),
    ("L2", "最贴切的那个字", 14, 18),
    ("L3", "我把夜色唱成歌", 20, 24),
)
PROTECTED = ("chords", "bassEvents", "lyrics", "manualFills", "notes", "markers", "sections", "title", "key", "bpm")


def song(**changes):
    fields = dict(
        id=PROJECT_ID, title="版面对齐", duration=60, bpm=120,
        lyrics=[Lyric(id=lyric_id, text=text, start=start, end=end, source="manual", locked=True, order=index)
                for index, (lyric_id, text, start, end) in enumerate(LYRICS)],
        chords=[Chord(id="harmony-1", bar=1, beat=1, label="Cmaj7", source="manual", locked=True)],
        bassEvents=[BassEvent(id="bass-1", start=1, end=2, pitchClass=7, source="manual", locked=True)],
        manualFills=[ManualFill(id="fill-1", notes=[ManualFillNote(id="fill-note-1", digit=3, start=2, end=2.25)])],
        notes=[Note(id="note-1", midi=36, start=1, duration=.5, source="manual", locked=True)],
        markers=[Marker(id="mark-1", time=4, label="FILL", text="保留")],
    )
    fields.update(changes)
    return Project(**fields)


def protected(project: Project) -> dict:
    data = project.model_dump()
    return {name: data[name] for name in PROTECTED}


def box(text, x, y, width=16, height=14, page=0) -> Glyph:
    return Glyph(text, x, y, x + width, y + height, page)


def small_pdf(content: bytes) -> bytes:
    """Create a standalone one-page text fixture with a real cross-reference table."""
    objects = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
               b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>",
               b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
               b"<</Length %d>>\nstream\n" % len(content) + content + b"\nendstream"]
    doc = io.BytesIO(b"%PDF-1.4\n")
    doc.seek(0, 2)
    offsets = []
    for i, obj in enumerate(objects, 1):
        offsets.append(doc.tell())
        doc.write(b"%d 0 obj\n" % i + obj + b"\nendobj\n")
    xref = doc.tell()
    doc.write(b"xref\n0 6\n0000000000 65535 f \n")
    for offset in offsets:
        doc.write(b"%010d 00000 n \n" % offset)
    doc.write(b"trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % xref)
    return doc.getvalue()


def characters(text, x, y, step=18):
    return [box(char, x + index * step, y) for index, char in enumerate(text)]


def two_column_chart() -> list[Glyph]:
    """Left column is the verse; the right column has the chorus and a second print of the verse."""
    glyphs = [box("主歌", 40, 20, 36), box("G", 40, 48), box("A", 112, 48), *characters("该怎么去形容你", 40, 72)]
    glyphs += [box("Bm", 40, 120, 20), *characters("最贴切的那个字", 40, 144)]
    glyphs += [box("副歌", 430, 20, 36), box("E7", 430, 48, 20), *characters("我把夜色唱成歌", 430, 72)]
    glyphs += [box("主歌", 430, 200, 36), box("G", 430, 228), box("A", 430 + 4 * 18, 228)]
    glyphs += [*characters("该怎么去形容你", 430, 252), box("Bm", 430, 300, 20), *characters("最贴切的那个字", 430, 324)]
    return glyphs


def intro_chart() -> list[Glyph]:
    glyphs = [box("前奏", 40, 16, 36)]
    for text, x, width in (("|", 40, 8), ("G", 52, 16), ("-", 74, 12), ("|", 96, 8), ("A", 110, 16), ("-", 132, 12), ("|", 154, 8)):
        glyphs.append(box(text, x, 44, width))
    glyphs += [box("主歌", 40, 90, 36), box("Bm", 40, 118, 20), *characters("该怎么去形容你", 40, 142)]
    return glyphs


def lyric_column(rows) -> list[Glyph]:
    glyphs = []
    y = 20
    for section, chord, text in rows:
        glyphs.append(box(section, 40, y, 36))
        y += 28
        glyphs.append(box(chord, 40, y, 20))
        y += 24
        glyphs.extend(characters(text, 40, y))
        y += 40
    return glyphs


class GuitarChordTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root_patch = patch.object(storage, "DATA_ROOT", Path(self.temporary.name))
        self.root_patch.start()
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.root_patch.stop()
        self.temporary.cleanup()

    def save(self, project: Project) -> dict:
        storage.save(project)
        return protected(storage.load(PROJECT_ID))

    def post_chart(self, glyphs):
        with patch("backend.guitar_chords.extract_glyphs", return_value=glyphs):
            return self.client.post(
                f"/api/projects/{PROJECT_ID}/chords/import-pdf",
                files={"file": ("chart.pdf", b"%PDF-1.4\n% synthetic chart\n", "application/pdf")},
            )

    def test_pdf_lyrics_preserve_existing_times_and_leave_new_occurrences_untimed(self):
        self.save(song())
        base = f"/api/projects/{PROJECT_ID}"
        files = {"file": ("ref.pdf", b"%PDF-1.4", "application/pdf")}
        with patch("backend.guitar_chords.extract_glyphs", return_value=two_column_chart()):
            preview = self.client.post(base + "/chords/preview-pdf", files=files).json()
            response = self.client.post(base + "/chords/import-pdf?lyricSource=pdf", files=files)
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()["project"]
        self.assertEqual([line["text"] for line in result["lyrics"]], preview["lines"])
        timed = {line["id"]: (line["start"], line["end"]) for line in result["lyrics"] if not line["timePending"]}
        self.assertEqual(timed, {key: (start, end) for key, _, start, end in LYRICS})
        self.assertEqual(sum(line["timePending"] for line in result["lyrics"]), 2)
        for chord in result["guitarChords"]:
            if chord["lyricId"] not in timed:
                self.assertIsNone(chord["start"])

    def test_old_client_put_preserves_final_choices(self):
        project = song(finalSheet={"source":"pdf", "marks":[{"key":"pdf:L1:0:0","symbol":"D","kind":"lyric",
                       "lyricId":"L1","offset":0,"token":"该","edited":True}],"removed":["pdf:former"]})
        self.save(project)
        old = project.model_dump(exclude={"finalSheet"})
        response = self.client.put(f"/api/projects/{PROJECT_ID}", json=old)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(storage.load(PROJECT_ID).finalSheet, project.finalSheet)

    def test_single_printed_line_aligns_to_three_separate_sung_occurrences(self):
        repeated = [Lyric(id=str(i), text="潮声又落下", start=t, end=t+4, order=i)
                    for i, t in enumerate((2, 12, 22))]
        changed = Lyric(id="changed", text="潮声又停了", start=32, end=35, order=3)
        glyphs = [box("副歌", 40, 20, 36), box("Bm", 40, 48), *characters("潮声又落下", 40, 72)]
        result = glyphs_to_candidates(glyphs, song(lyrics=[*repeated, changed]), grid=False)
        self.assertEqual([(c.lyricId, c.start, c.symbol) for c in result.chords],
                         [(str(i), t, "Bm") for i, t in enumerate((2, 12, 22))])
        self.assertEqual(len({c.id for c in result.chords}), 3)
        self.assertIn("changed", result.review_ids)

    def test_symbol_grammar_accepts_chart_marks_only(self):
        accepted = (
            "G", "A", "Bm", "E7", "Gm", "F#m", "Bb", "Cmaj7", "Asus4", "D/F#", "Cadd9",
            "Em7", "Gsus2", "F#m7", "Bbmaj7", "C#m7", "Am7sus4", "G7b9", "G7(b9)", "Bdim",
        )
        for symbol in accepted:
            with self.subTest(symbol=symbol):
                self.assertTrue(GuitarChord(id="mark-" + symbol, symbol=symbol).symbol)
        for symbol in ("H7", "该", "hello", "Gmajor", " "):
            with self.subTest(symbol=symbol):
                with self.assertRaises(ValidationError):
                    GuitarChord(id="bad", symbol=symbol)

    def test_old_project_without_guitar_chords_loads_and_is_not_rewritten(self):
        self.save(song())
        path = storage.project_dir(PROJECT_ID) / "project.json"
        payload = json.loads(path.read_text(encoding="utf-8"))
        payload.pop("guitarChords")
        original = json.dumps(payload, ensure_ascii=False, indent=2)
        path.write_text(original, encoding="utf-8")
        response = self.client.get(f"/api/projects/{PROJECT_ID}")
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["guitarChords"], [])
        self.assertEqual(body["lyrics"][0]["text"], "该怎么去形容你")
        self.assertEqual(body["chords"][0]["label"], "Cmaj7")
        self.assertEqual(body["bassEvents"][0]["pitchClass"], 7)
        self.assertEqual(body["manualFills"][0]["notes"][0]["digit"], 3)
        self.assertEqual(path.read_text(encoding="utf-8"), original)

    def test_save_without_the_field_keeps_guitar_chords(self):
        project = song()
        project.guitarChords = [GuitarChord(
            id="kept", symbol="G", section="主歌", lyricId="L1", charOffset=0, start=10, end=12,
            status="confirmed", source="pdf",
        )]
        storage.save(project)
        payload = storage.load(PROJECT_ID).model_dump()
        payload.pop("guitarChords")
        response = self.client.put(f"/api/projects/{PROJECT_ID}", json=payload)
        self.assertEqual(response.status_code, 200, response.text)
        saved = storage.load(PROJECT_ID)
        self.assertEqual(saved.guitarChords[0].id, "kept")
        self.assertEqual(saved.guitarChords[0].status, "confirmed")
        self.assertEqual(saved.bassEvents[0].pitchClass, 7)
        self.assertEqual(saved.manualFills[0].notes[0].digit, 3)
        self.assertEqual(saved.lyrics[0].text, "该怎么去形容你")

    def test_lyric_text_edit_detaches_the_link_without_moving_other_tracks(self):
        project = song()
        project.guitarChords = [GuitarChord(
            id="kept", symbol="G", lyricId="L1", charOffset=0, start=10, end=12, status="confirmed",
        )]
        storage.save(project)
        payload = storage.load(PROJECT_ID).model_dump()
        payload["lyrics"][0]["text"] = "该怎么去形容你呀"
        response = self.client.put(f"/api/projects/{PROJECT_ID}", json=payload)
        self.assertEqual(response.status_code, 200, response.text)
        saved = storage.load(PROJECT_ID)
        self.assertEqual(saved.lyrics[0].text, "该怎么去形容你呀")
        self.assertIsNone(saved.guitarChords[0].lyricId)
        self.assertIsNone(saved.guitarChords[0].charOffset)
        self.assertEqual((saved.guitarChords[0].symbol, saved.guitarChords[0].start, saved.guitarChords[0].status), ("G", 10, "confirmed"))
        self.assertEqual(saved.bassEvents[0].id, "bass-1")
        self.assertEqual(saved.chords[0].label, "Cmaj7")
        self.assertEqual(saved.manualFills[0].notes[0].digit, 3)

    def test_analysis_merge_does_not_replace_guitar_chords(self):
        project = song()
        project.guitarChords = [GuitarChord(
            id="kept", symbol="E7", lyricId="L3", charOffset=0, start=20, end=24, status="manual", source="manual",
        )]
        storage.save(project)
        merged = storage.merge_candidates(storage.load(PROJECT_ID), {
            "bassEvents": [BassEvent(id="new-bass", start=3, end=4, pitchClass=2, source="analysis")],
            "chords": [Chord(id="new-harmony", bar=2, beat=1, label="D", source="analysis")],
            "lyrics": [Lyric(id="new-lyric", text="替换歌词", start=1, end=2, source="analysis")],
        })
        self.assertEqual([(chord.id, chord.symbol, chord.lyricId) for chord in merged.guitarChords], [("kept", "E7", "L3")])
        self.assertEqual(merged.lyrics[0].text, "该怎么去形容你")
        self.assertEqual(merged.chords[0].label, "Cmaj7")
        self.assertEqual(merged.bassEvents[0].id, "bass-1")

    def test_two_column_repeat_aligns_once_and_leaves_other_tracks(self):
        before = self.save(song())
        direct = glyphs_to_candidates(two_column_chart(), storage.load(PROJECT_ID), grid=True)
        self.assertEqual([(chord.lyricId, chord.charOffset, chord.symbol, chord.section) for chord in direct.chords], [
            ("L1", 0, "G", "主歌"), ("L1", 4, "A", "主歌"), ("L2", 0, "Bm", "主歌"), ("L3", 0, "E7", "副歌"),
        ])
        self.assertEqual([chord.start for chord in direct.chords], [10, 10 + 4 * (4 / len(LYRICS[0][1])), 14, 20])
        self.assertIn(REPEAT_WARNING, direct.warnings)
        response = self.post_chart(two_column_chart())
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["note"], IMPORT_NOTE)
        self.assertIn(REPEAT_WARNING, body["warnings"])
        self.assertTrue(all(chord["status"] == "candidate" for chord in body["added"]))
        saved = storage.load(PROJECT_ID)
        self.assertEqual([(chord.lyricId, chord.charOffset, chord.symbol) for chord in saved.guitarChords], [
            ("L1", 0, "G"), ("L1", 4, "A"), ("L2", 0, "Bm"), ("L3", 0, "E7"),
        ])
        self.assertEqual(protected(saved), before)
        self.assertEqual(saved.revision, 2)

    def test_punctuation_and_leading_spaces_map_back_to_the_saved_lyric(self):
        project = song()
        project.lyrics[0].text = "  该怎么去，形容你"
        storage.save(project)
        draft = glyphs_to_candidates(two_column_chart(), storage.load(PROJECT_ID), grid=False)
        first, second = draft.chords[0], draft.chords[1]
        self.assertEqual((first.lyricId, first.charOffset, first.symbol), ("L1", 2, "G"))
        self.assertEqual((second.lyricId, second.charOffset, second.symbol), ("L1", 7, "A"))
        self.assertAlmostEqual(first.start, 10 + 4 * (2 / len(project.lyrics[0].text)))
        self.assertAlmostEqual(second.start, 10 + 4 * (7 / len(project.lyrics[0].text)))

    def test_pdf_rows_cross_saved_fragments_and_split_a_single_lyric(self):
        self.save(song(lyrics=[
            Lyric(id="a", text="晚风", start=2, end=4),
            Lyric(id="b", text="吹过，长街", start=5, end=10),
            Lyric(id="c", text="灯火渐远", start=11, end=15),
        ]))
        glyphs = [box("G", 40, 24), box("A", 76, 24), *characters("晚风吹过", 40, 48),
                  box("Em", 40, 84), box("D", 94, 84), *characters("长街灯火渐远", 40, 108)]
        response = self.post_chart(glyphs)
        self.assertEqual(response.status_code, 200, response.text)
        chords = response.json()["added"]
        self.assertEqual([(c["symbol"], c["lyricId"], c["charOffset"], c["start"]) for c in chords],
                         [("G", "a", 0, 2), ("A", "b", 0, 5), ("Em", "b", 3, 8), ("D", "c", 1, 12)])
        self.assertEqual(chords[1]["end"], chords[2]["start"])
        self.assertIn(ESTIMATED_TIMING, response.json()["warnings"])

    def test_absent_first_verse_phrase_does_not_take_the_next_verse_occurrence(self):
        lines = ["晚风如歌", "清晨醒来", "晚风如歌", "路灯一盏盏渐远", "清晨醒来"]
        self.save(song(lyrics=[Lyric(id=str(i), text=text, start=i * 4, end=i * 4 + 4)
                               for i, text in enumerate(lines)]))
        glyphs = []
        for i, text in enumerate(["晚风如歌路灯一盏盏渐远", "清晨醒来"] * 2):
            y = 30 + 70 * i
            glyphs += [box("G", 40, y), *characters(text, 40, y + 24)]
            if len(text) > 4:
                glyphs.append(box("D", 40 + 18 * 4, y))
        response = self.post_chart(glyphs)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn(PARTIAL_WARNING, response.json()["warnings"])
        self.assertEqual([(c["symbol"], c["lyricId"]) for c in response.json()["added"]],
                         [("G", "0"), ("G", "1"), ("G", "2"), ("D", "3"), ("G", "4")])

    def test_observed_word_onset_takes_precedence_over_line_proportion(self):
        project = song(lyrics=[Lyric(id="a", text="晚风吹过", start=2, end=9)], lyricAlignment={
            "detectedSegments": [{"id": "seg", "text": "晚风吹过", "start": 2, "end": 9, "words": [
                {"text": "晚风", "start": 2.1, "end": 3, "confidence": .9},
                {"text": "吹过", "start": 7.8, "end": 8.4, "confidence": .9},
            ]}],
        })
        self.save(project)
        glyphs = [box("G", 40, 24), box("A", 76, 24), *characters("晚风吹过", 40, 48)]
        response = self.post_chart(glyphs)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual([c["start"] for c in response.json()["added"]], [2.1, 7.8])
        self.assertNotIn(ESTIMATED_TIMING, response.json()["warnings"])

    def test_intro_without_a_grid_stays_untimed_and_lyric_chords_snap(self):
        before = self.save(song(bpm=96, offset=0, beatTimes=[], sections=[]))
        response = self.post_chart(intro_chart())
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["note"], IMPORT_NOTE)
        self.assertIn(UNTIMED_GRID, body["warnings"])
        saved = storage.load(PROJECT_ID)
        intro = [chord for chord in saved.guitarChords if chord.section == "前奏"]
        lyric = next(chord for chord in saved.guitarChords if chord.lyricId == "L1")
        self.assertEqual([(chord.symbol, chord.start, chord.bar) for chord in intro], [("G", None, None), ("A", None, None)])
        self.assertEqual(sorted(body["untimedIds"]), sorted(chord.id for chord in intro))
        self.assertEqual((lyric.symbol, lyric.charOffset, lyric.start), ("Bm", 0, 10))
        self.assertEqual(protected(saved), before)

    def test_intro_uses_the_measure_grid_when_one_exists(self):
        project = song(beatTimes=[0, .5], offset=0, bpm=120)
        self.save(project)
        response = self.post_chart(intro_chart())
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn(UNTIMED_GRID, response.json()["warnings"])
        saved = storage.load(PROJECT_ID)
        intro = [chord for chord in saved.guitarChords if chord.section == "前奏"]
        self.assertEqual([(chord.symbol, chord.bar, chord.beat) for chord in intro], [("G", 1, 1), ("A", 2, 1)])
        self.assertAlmostEqual(intro[0].start, beat_to_time(saved, 1, 1))
        self.assertAlmostEqual(intro[1].start, beat_to_time(saved, 2, 1))
        self.assertEqual(response.json()["untimedIds"], [])

    def test_reimport_preserves_confirmed_and_manual_chords(self):
        before = self.save(song())
        first = self.post_chart(two_column_chart())
        self.assertEqual(first.status_code, 200, first.text)
        initial = {chord["symbol"]: chord for chord in first.json()["project"]["guitarChords"]}
        confirmed = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{initial['G']['id']}",
            json={"status": "confirmed", "revision": first.json()["project"]["revision"]},
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.text)
        self.assertEqual(confirmed.json()["chord"]["source"], "pdf")
        edited = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{initial['A']['id']}",
            json={"symbol": "F#m", "revision": confirmed.json()["project"]["revision"]},
        )
        self.assertEqual(edited.status_code, 200, edited.text)
        self.assertEqual((edited.json()["chord"]["status"], edited.json()["chord"]["source"]), ("manual", "manual"))
        second = self.post_chart(two_column_chart())
        self.assertEqual(second.status_code, 200, second.text)
        body = second.json()
        self.assertEqual(body["note"], IMPORT_NOTE)
        self.assertIn(COLLISION_WARNING, body["warnings"])
        saved = storage.load(PROJECT_ID)
        by_symbol = {chord.symbol: chord for chord in saved.guitarChords}
        self.assertEqual(set(by_symbol), {"G", "F#m", "Bm", "E7"})
        self.assertEqual((by_symbol["G"].id, by_symbol["G"].status, by_symbol["G"].source, by_symbol["G"].charOffset),
                         (initial["G"]["id"], "confirmed", "pdf", 0))
        self.assertEqual((by_symbol["F#m"].id, by_symbol["F#m"].status, by_symbol["F#m"].lyricId, by_symbol["F#m"].charOffset),
                         (initial["A"]["id"], "manual", "L1", 4))
        self.assertNotEqual(by_symbol["Bm"].id, initial["Bm"]["id"])
        self.assertEqual(by_symbol["Bm"].status, "candidate")
        self.assertNotIn("A", by_symbol)
        self.assertEqual(protected(saved), before)

    def test_match_failures_return_chinese_detail_and_write_nothing(self):
        before = self.save(song())
        cases = (
            (lyric_column([("主歌", "G", "窗外的雨一直在下"), ("副歌", "A", "路灯照着空空的街")]), WRONG_SONG),
            (lyric_column([("副歌", "E7", LYRICS[2][1]), ("主歌", "Bm", LYRICS[1][1]), ("主歌", "G", LYRICS[0][1])]), CANNOT_MATCH),
            (intro_chart()[:8], NO_LYRIC_CONFIRM),
            (characters("该怎么去形容你", 40, 40), NO_CHORDS),
        )
        for glyphs, detail in cases:
            with self.subTest(detail=detail):
                response = self.post_chart(glyphs)
                self.assertEqual(response.status_code, 422, response.text)
                self.assertEqual(response.json()["detail"], detail)
                saved = storage.load(PROJECT_ID)
                self.assertEqual(saved.guitarChords, [])
                self.assertEqual(saved.revision, 1)
                self.assertEqual(protected(saved), before)
        empty = song(lyrics=[])
        self.save(empty)
        missing = self.post_chart(two_column_chart())
        self.assertEqual(missing.status_code, 422, missing.text)
        self.assertEqual(missing.json()["detail"], NO_LYRICS)
        self.assertEqual(storage.load(PROJECT_ID).lyrics, [])
        self.assertEqual(storage.load(PROJECT_ID).guitarChords, [])

    def test_missing_local_ocr_reports_error_without_writing(self):
        before = self.save(song())
        outlines = b"".join(b"%d 110 2 8 re f\n" % (50 + i * 4) for i in range(16))
        with patch("backend.chord_pdf._windows_available", return_value=False), patch("backend.chord_pdf._tesseract", return_value=None):
            response = self.client.post(
                f"/api/projects/{PROJECT_ID}/chords/import-pdf",
                files={"file": ("chart.pdf", small_pdf(outlines), "application/pdf")},
            )
        self.assertEqual(response.status_code, 503, response.text)
        self.assertIn("Tesseract", response.json()["detail"])
        self.assertEqual(storage.load(PROJECT_ID).revision, 1)
        self.assertEqual(protected(storage.load(PROJECT_ID)), before)

    def test_text_layer_keeps_chord_above_the_lyric_without_running_ocr(self):
        content = b"BT /F1 12 Tf 20 240 Td (Bm) Tj 0 -20 Td (Moonlight) Tj ET"
        with patch("backend.chord_pdf._ocr_image", side_effect=AssertionError("native text requires no OCR")):
            chord, lyric = extract_glyphs(small_pdf(content))
        self.assertEqual([chord.text, lyric.text], ["Bm", "Moonlight"])
        self.assertLess(chord.y1, lyric.y0)
        self.assertAlmostEqual(chord.x0, lyric.x0, delta=1.0)

    def test_native_key_and_title_do_not_hide_flattened_chart(self):
        outline_score = b"".join(b"%d 120 3 8 re f\n" % (40 + i * 5) for i in range(16))
        pdf = small_pdf(b"BT /F1 12 Tf 20 270 Td (Title in D) Tj ET\n" + outline_score)
        expected = [box("Am", 45, 70), box("Moonlight", 45, 100)]
        with patch("backend.chord_pdf._ocr_image", return_value=expected) as ocr:
            self.assertEqual(extract_glyphs(pdf), expected)
            ocr.assert_called_once()

    def test_text_only_footer_needs_no_ocr(self):
        with patch("backend.chord_pdf._ocr_image", side_effect=AssertionError("unexpected OCR")):
            result = extract_glyphs(small_pdf(b"BT /F1 9 Tf 125 8 Td (Page 2) Tj ET"))
        self.assertEqual([g.text for g in result], ["Page", "2"])

    def test_ocr_section_suppresses_fingering_legend_and_gaps_anchor_to_next_character(self):
        glyphs = [box("G", 30, 10), box("D", 90, 10), *characters("前奏", 30, 44),
                  box("G", 30, 72), *characters("主歌", 30, 125),
                  box("Am", 60, 155), box("Bm", 102, 155),
                  box("天", 40, 180), box("空", 90, 180), box("蓝", 120, 180)]
        intro, verse = layout_items(glyphs, 4)
        self.assertEqual([m.symbol for m in intro.bar_chords], ["G"])
        self.assertEqual([(m.symbol, m.offset) for m in verse.lyric_chords], [("Am", 1), ("Bm", 2)])

    def test_sung_words_after_unheaded_instrumental_keep_an_unknown_section(self):
        glyphs = [box("间奏", 30, 10), box("G", 30, 40), box("Am", 30, 130),
                  *characters("天色蓝", 30, 154)]
        instrumental, lyric = layout_items(glyphs, 4)
        self.assertEqual(instrumental.section, "间奏")
        self.assertEqual(lyric.lyric_chords[0].symbol, "Am")
        self.assertIsNone(lyric.section)

    def test_tesseract_coordinates(self):
        tsv = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t12\t30\t20\t14\t15\tBm\n"
        word = parse_tesseract_tsv(tsv, 2)[0]
        self.assertEqual((word.text, word.page, word.x0, word.y0, word.x1, word.y1), ("Bm", 2, 12, 30, 32, 44))

    def test_patch_confirms_edits_and_rejects_bad_requests(self):
        self.save(song())
        imported = self.post_chart(two_column_chart())
        chord = next(item for item in imported.json()["project"]["guitarChords"] if item["symbol"] == "Bm")
        revision = imported.json()["project"]["revision"]
        missing = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/missing",
            json={"status": "confirmed", "revision": revision},
        )
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json()["detail"], "找不到要修改的吉他和弦。")
        stale = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{chord['id']}",
            json={"status": "confirmed", "revision": revision - 1},
        )
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()["detail"], "工程已被更新，请重新加载后保存。")
        bad_symbol = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{chord['id']}",
            json={"symbol": "不是和弦", "revision": revision},
        )
        self.assertEqual(bad_symbol.status_code, 422)
        self.assertEqual(bad_symbol.json()["detail"], "和弦标记格式无法识别。")
        bad_offset = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{chord['id']}",
            json={"lyricId": "L2", "charOffset": 80, "revision": revision},
        )
        self.assertEqual(bad_offset.status_code, 422)
        self.assertEqual(bad_offset.json()["detail"], "和弦的字词位置超出歌词长度。")
        bad_lyric = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{chord['id']}",
            json={"lyricId": "missing-line", "charOffset": 0, "revision": revision},
        )
        self.assertEqual(bad_lyric.status_code, 422)
        self.assertEqual(bad_lyric.json()["detail"], "找不到要对齐的歌词。")
        moved = self.client.patch(
            f"/api/projects/{PROJECT_ID}/guitar-chords/{chord['id']}",
            json={"lyricId": "L3", "charOffset": 1, "status": "confirmed", "revision": revision},
        )
        self.assertEqual(moved.status_code, 200, moved.text)
        updated = moved.json()["chord"]
        self.assertEqual((updated["lyricId"], updated["charOffset"], updated["status"], updated["symbol"]), ("L3", 1, "confirmed", "Bm"))
        self.assertAlmostEqual(updated["start"], 20 + 4 * (1 / len(LYRICS[2][1])))
        self.assertEqual(storage.load(PROJECT_ID).bassEvents[0].pitchClass, 7)
        self.assertEqual(storage.load(PROJECT_ID).lyrics[1].text, "最贴切的那个字")

    def test_upload_rejects_a_non_pdf_without_touching_the_project(self):
        before = self.save(song())
        response = self.client.post(
            f"/api/projects/{PROJECT_ID}/chords/import-pdf",
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["detail"], "上传的文件不是有效的 PDF。")
        empty = self.client.post(
            f"/api/projects/{PROJECT_ID}/chords/import-pdf",
            files={"file": ("chart.pdf", b"", "application/pdf")},
        )
        self.assertEqual(empty.status_code, 400)
        self.assertEqual(empty.json()["detail"], "和弦谱文件为空。")
        self.assertEqual(storage.load(PROJECT_ID).revision, 1)
        self.assertEqual(protected(storage.load(PROJECT_ID)), before)
        health = self.client.get("/api/health")
        self.assertIsInstance(health.json()["capabilities"]["guitarChordPdf"]["available"], bool)
