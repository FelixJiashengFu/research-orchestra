"""Render the workbench figure scene as TikZ for the exported manuscript.

The scene holds finished geometry in millimetres. Nothing is recomputed here,
so the figure in LaTeX and the one downloaded as SVG or PNG always agree.
"""

from __future__ import annotations

import math
import re

ANCHORS = {"start": "base west", "middle": "base", "end": "base east"}


def number(value: object) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("Invalid figure geometry")
    return f"{value:.3f}".rstrip("0").rstrip(".") or "0"


def tikz(scene: dict, tex_text) -> list[str]:
    """Return the lines of one figure environment."""
    colors: dict[str, str] = {}

    def color(value: str) -> str:
        if not isinstance(value, str) or not re.fullmatch(r"#[0-9a-f]{6}", value):
            raise ValueError("Invalid figure color")
        return colors.setdefault(value, "ro" + chr(ord("A") + len(colors)))

    def point(x: object, y: object) -> str:
        return f"({number(x)},{number(y)})"

    body = []
    for item in scene["items"]:
        opacity = f",opacity={number(item['o'])}" if "o" in item else ""
        if item["k"] == "line":
            dash = ""
            if "dash" in item:
                on, off = map(number, item["dash"])
                dash = f",dash pattern=on {on}mm off {off}mm"
            body.append(rf"\draw[{color(item['c'])},line width={number(item['w'])}mm{dash}{opacity}] "
                        f"{point(item['x1'], item['y1'])} -- {point(item['x2'], item['y2'])};")
        elif item["k"] == "dot":
            edge = f",draw={color(item['stroke'])},line width={number(item['w'])}mm" if "stroke" in item else ""
            body.append(rf"\path[fill={color(item['fill'])}{edge}{opacity}] {point(item['x'], item['y'])} "
                        f"circle[radius={number(item['r'])}mm];")
        elif item["k"] == "text":
            # SVG turns clockwise for positive angles, TikZ the other way.
            turn = f",rotate={number(-item['rotate'])}" if "rotate" in item else ""
            size = number(item["size"])
            weight = r"\bfseries" if item.get("bold") else ""
            body.append(rf"\node[anchor={ANCHORS[item['anchor']]},text={color(item['c'])}{turn}] at "
                        rf"{point(item['x'], item['y'])} {{\fontsize{{{size}}}{{{size}}}\selectfont{weight}{{}}"
                        rf"{tex_text(item['s'])}}};")
        else:
            raise ValueError("Unknown figure item")
    return [
        r"\ifdefined\tikzpicture",
        r"\begin{figure}[htbp]\centering",
        *(rf"\definecolor{{{name}}}{{HTML}}{{{value[1:].upper()}}}" for value, name in colors.items()),
        r"\begin{tikzpicture}[x=1mm,y=-1mm,every node/.style={inner sep=0pt,outer sep=0pt,font=\sffamily}]",
        rf"\useasboundingbox (0,0) rectangle {point(scene['width'], scene['height'])};",
        *body,
        r"\end{tikzpicture}",
        r"\par\medskip\parbox{0.96\linewidth}{\small " + tex_text(scene["caption"]) + "}",
        r"\end{figure}",
        r"\fi",
    ]
