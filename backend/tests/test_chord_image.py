import unittest

from PIL import Image, ImageDraw, ImageFont

from backend.chord_chart import Glyph
from backend.chord_image import recover_chord_glyphs


class PrintedChordTests(unittest.TestCase):
    def test_missing_labels_use_visible_ink_and_keep_their_own_coordinates(self):
        image = Image.new("L", (430, 220), "white")
        draw = ImageDraw.Draw(image)
        font = ImageFont.load_default(size=28)

        def print_label(text, x, y):
            draw.text((x, y), text, font=font, fill="black")
            return Glyph(text, *draw.textbbox((x, y), text, font=font), page=0)

        examples = [print_label("G", 16, 10), print_label("Bm", 180, 10)]
        print_label("G", 55, 80)
        print_label("Bm", 205, 80)
        long_word = print_label("Bm7", 275, 125)
        other_page = Glyph("A", 0, 0, 25, 23, page=1)
        original = examples + [long_word, other_page]
        result = recover_chord_glyphs(image, original, page=0)
        extra = sorted((g for g in result if g not in original), key=lambda g: g.x0)
        self.assertEqual([g.text for g in extra], ["G", "Bm"])
        for g, x in zip(extra, [55, 205]):
            self.assertAlmostEqual(g.x0, x, delta=4)
            self.assertGreaterEqual(g.y0, 80)
        self.assertIn(other_page, result)
        self.assertIn(long_word, result)

    def test_page_without_examples_does_not_create_labels(self):
        image = Image.new("L", (60, 60), "white")
        self.assertEqual(recover_chord_glyphs(image, [], 0), [])
