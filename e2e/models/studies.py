"""The studies of the end to end tests: many series under one curve and an information figure.

A panel of the cumulative amount of hydrochlorothiazide in the urine with sixteen series of
study data under its one curve, the eight groups of Patel 1984, the two of Weir 1998 and six
subjects of Beermann 1976, which is the most series whose markers the renderer tells apart, and
a panel of the first ten of them; and an app whose information view shows a static figure of the
model (`App.information_figure`), an SVG of about 900 kB as the drawing of a whole-body model of
a factory is. The drawing is written when the module is imported into a directory of its own,
the root of the project, so the repository carries no file of that size. It is built from the
HCTZ example of sbmlsim (`examples/panels/hctz.py`) and served by the service of the end to end
tests (`playwright.config.ts`), which puts this directory on the path of python.
"""

import atexit
import shutil
import tempfile
from pathlib import Path
from typing import Final

from examples.hctz_fitting import MODEL_PATH
from examples.panels.hctz import DOSE_RANGE, MR_HCTZ, PROJECT as HCTZ
from sbmlsim.panel import App, AppPage, Panel, PanelCurve, PanelData, PanelSimulation
from sbmlsim.project import Project

#: the series of the studies, the dataset, its rows and the column of the values
SERIES: Final = (
    *(
        (f"patel1984_{dose}_{form}", f"Patel 1984 ({dose} mg, {form})", "Patel1984_Fig2", "mean")
        for dose in (25, 50, 100, 200)
        for form in ("tab", "sus")
    ),
    ("weir1998_25", "Weir 1998 (25 mg)", "Weir1998_Fig3", "mean"),
    ("weir1998_25_kombi", "Weir 1998 (25 mg, combined)", "Weir1998_Fig3", "mean"),
    *(
        (f"beermann1976_{group}", f"Beermann 1976 ({label})", "Beermann1976_Tab1A", "value")
        for group, label in (
            ("hctz5po_1", "5 mg, subject 1"),
            ("hctz5po_2", "5 mg, subject 2"),
            ("hctz5po_3", "5 mg, subject 3"),
            ("hctz5po_4", "5 mg, subject 4"),
            ("hctz50po_I", "50 mg, subject I"),
            ("hctz50po_II", "50 mg, subject II"),
        )
    ),
)


def _label_of(series_id: str, dataset: str) -> str:
    """Get the label of the rows of a series in its dataset."""
    if dataset == "Patel1984_Fig2":
        _, dose, form = series_id.split("_")
        return f"amount_cumulative_hctz{dose}_{form}"
    if dataset == "Weir1998_Fig3":
        return "amount_cumulative_" + series_id.removeprefix("weir1998_").replace("25", "hctz25")
    return "amount_urine_" + series_id.removeprefix("beermann1976_")


#: the series under the urine curve, in their order
DATA: Final = tuple(
    PanelData(
        id=series_id,
        label=label,
        curve="Aurine_hctz",
        dataset=dataset,
        x="time",
        y=column,
        sel={"label": _label_of(series_id, dataset)},
        conversion=MR_HCTZ,
    )
    for series_id, label, dataset, column in SERIES
)

#: the oral dose, over the range of the doses of the studies
DOSE: Final = DOSE_RANGE.model_copy(update={"min": 5.0, "max": 200.0, "default": 100.0})

#: the simulation of both panels, two days of a single oral dose
SIMULATION: Final = PanelSimulation(end=48 * 60.0, points=100, x_unit="hr")

#: the panel of sixteen series under one curve
URINE_ALL: Final = Panel(
    id="urine_all",
    title="Urinary excretion in sixteen series",
    subtitle="the cumulative amount of hydrochlorothiazide in the urine",
    x_label="time",
    y_label="amount excreted",
    knobs=(DOSE,),
    curves=(PanelCurve(id="Aurine_hctz", label="urine", unit="umol"),),
    data=DATA,
    simulation=SIMULATION,
)

#: the panel of the first ten of them
URINE_TEN: Final = URINE_ALL.model_copy(
    update={"id": "urine_ten", "title": "Urinary excretion in ten series", "data": DATA[:10]}
)

#: the bytes the drawing of the information view is padded to, below the 1 MiB of sbmlsim
FIGURE_BYTES: Final = 900 * 1024


def _drawing(size: int) -> str:
    """Get an SVG of a body of organs, wider than high, padded with a grid of fine lines to size.

    The grid is many small elements, which is what makes the drawing of a factory large, and it
    is drawn in a colour which leaves the organs readable.
    """
    label = 'text-anchor="middle" font-family="sans-serif" font-size="22"'
    organs = (
        '<rect x="40" y="40" width="160" height="320" rx="24" fill="#d9e8f5" stroke="#3b6e99"/>'
        f'<text x="120" y="210" {label} fill="#1d3b55">liver</text>'
        '<rect x="260" y="40" width="160" height="150" rx="24" fill="#f5e0d9" stroke="#99503b"/>'
        f'<text x="340" y="122" {label} fill="#55271d">kidney</text>'
        '<rect x="260" y="210" width="160" height="150" rx="24" fill="#e2f0d9" stroke="#4e8a35"/>'
        f'<text x="340" y="292" {label} fill="#2a4d1c">gut</text>'
        '<rect x="480" y="40" width="280" height="320" rx="24" fill="#efe6f7" stroke="#6c4a8f"/>'
        f'<text x="620" y="210" {label} fill="#3a2650">plasma</text>'
    )
    head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400" width="800" height="400">'
    lines: list[str] = []
    length = len(head) + len(organs) + len("</svg>")
    index = 0
    while length < size:
        x = 2 + (index * 7) % 796
        y = 2 + (index * 13) % 396
        line = f'<path d="M{x} {y}h3" stroke="#c8ccd2" stroke-width="0.3"/>'
        lines.append(line)
        length += len(line)
        index += 1
    return head + "".join(lines) + organs + "</svg>"


def _root() -> Path:
    """Write the drawing into a directory of its own, removed at exit, and get the directory."""
    root = Path(tempfile.mkdtemp(prefix="sbmlsim-web-studies-"))
    atexit.register(shutil.rmtree, root, ignore_errors=True)
    (root / "overview.svg").write_text(_drawing(FIGURE_BYTES), encoding="utf-8")
    return root


#: the app of the studies, with the drawing of its information view
APP: Final = App(
    title="Hydrochlorothiazide studies",
    subtitle="study data under one curve",
    pages=(AppPage(id="studies", title="Studies", panels=("urine_ten", "urine_all")),),
    citation="König et al. (2026)",
    licenses=("CC BY 4.0",),
    information_figure="overview.svg",
)

#: the project of the studies, which the service serves
PROJECT: Final[Project] = HCTZ.replace(
    root=_root(),
    variants={"default": MODEL_PATH},
    panels={"urine_all": URINE_ALL, "urine_ten": URINE_TEN},
    app=APP,
)
