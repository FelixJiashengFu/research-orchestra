import unittest

import paper

SCENE = {
    "width": 160, "height": 66, "caption": "50% of a_b & \\input{x}",
    "items": [
        {"k": "line", "x1": 0, "y1": 1.5, "x2": 10, "y2": 1.5, "w": 0.2, "c": "#5d6875", "dash": [1, 0.8]},
        {"k": "dot", "x": 4, "y": 5, "r": 0.75, "fill": "#257de0", "stroke": "#ffffff", "w": 0.15, "o": 0.55},
        {"k": "text", "x": 3.2, "y": 30, "s": "x_1 {%}", "size": 8, "anchor": "middle", "c": "#1c2733", "rotate": -90},
    ],
}
TABLE = """| Round | Pairs | Baseline | Candidate | Improvement | Paired SD | Wins / ties / losses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [R1] | 6 | 2 | 1 | 1 | 0.5 | 6 / 0 / 0 |"""


class FigureTest(unittest.TestCase):
    def render(self, draft, scene=SCENE):
        return paper.latex("Title", draft, "Origin", "cvpr2025", scene)

    def test_the_figure_follows_the_measurements_once(self):
        source = self.render("Intro\n\n" + TABLE + "\n\nAfter")
        self.assertEqual(source.count(r"\begin{figure}"), 1)
        self.assertLess(source.index(r"\end{tabular}"), source.index(r"\begin{figure}"))
        self.assertLess(source.index(r"\end{figure}"), source.index("After"))
        # An author may delete the table. The figure then closes the document.
        self.assertIn(r"\end{figure}", self.render("Only text").split("Only text")[1])
        self.assertNotIn("tikz", paper.latex("Title", TABLE, "Origin", "cvpr2025"))

    def test_primitives_and_text_are_escaped(self):
        source = self.render(TABLE)
        self.assertIn(r"line width=0.2mm,dash pattern=on 1mm off 0.8mm] (0,1.5) -- (10,1.5);", source)
        self.assertIn(r"line width=0.15mm,opacity=0.55] (4,5) circle[radius=0.75mm];", source)
        self.assertIn(r"rotate=90] at (3.2,30) {\fontsize{8}{8}\selectfont{}x\_1 \{\%\}};", source)
        self.assertIn(r"\definecolor{roC}{HTML}{257DE0}", source)
        self.assertNotIn(r"\input{x}", source)

    def test_invalid_geometry_is_refused(self):
        for change in ({"x1": float("nan")}, {"c": "red}"}, {"w": "1"}, {"k": "image"}):
            item = dict(SCENE["items"][0], **change)
            with self.assertRaises(ValueError):
                self.render(TABLE, dict(SCENE, items=[item]))

    def test_every_cjk_fallback_is_balanced(self):
        source = paper.cjk_fonts()
        self.assertEqual(source.count("{"), source.count("}"))
        self.assertLess(source.index("Fandol"), source.index("SimSun"))


if __name__ == "__main__":
    unittest.main()
