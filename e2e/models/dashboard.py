"""The dashboards of the end to end tests: a drawing, 13 small panels and a map panel.

A page shaped like the dashboard of a model of a perfused organ: the drawing of the
perfusion, whose pump and oxygenator open the knobs of the flow and of the oxygen of
the inflow, thirteen small panels of readouts, which share a third knob, the oxygen
uptake, which no region of the drawing opens, one of them with a legend below its
plot, and a map panel of the zones of the lobule after them. A second page declares
the map in the middle of a row of small panels. It is built from the toy lobule of
sbmlsim (`examples/panels/lobule.py`) and served by the service of the end to end
tests (`playwright.config.ts`), which puts this directory on the path of python.
"""

from pathlib import Path
from typing import Final

from examples.panels.lobule import FLOW, LOBULE_MAP, O2_IN, SETUP_SVG
from examples.panels.lobule_model import MODEL_PATH
from sbmlsim.panel import (
    App,
    AppFigure,
    AppPage,
    Knob,
    PageScan,
    Panel,
    PanelCurve,
    PanelSimulation,
    Scenario,
)
from sbmlsim.project import Project

#: the knob of the oxygen uptake of a zone, which no region of the drawing opens
UPTAKE: Final = Knob(
    id="uptake",
    label="oxygen uptake",
    target="vmax",
    unit="nmol/min",
    min=6.0,
    max=24.0,
    steps=4,
    default=12.0,
)

#: the zones the small panels read, outermost to innermost
ZONES_READ: Final = (1, 4, 8, 12, 16, 20)

#: the small panels, the oxygen and the ATP of six zones
READOUTS: Final = tuple(
    Panel(
        id=f"{species.lower()}_z{zone}",
        title=f"{label}, zone {zone}",
        y_label=label,
        knobs=(FLOW, O2_IN, UPTAKE),
        curves=(
            PanelCurve(id=f"[{species}_z{zone}]", label=f"zone {zone}", unit="mmol/l"),
        ),
        simulation=PanelSimulation(end=120.0, points=120),
    )
    for species, label in (("O2", "oxygen"), ("ATP", "ATP"))
    for zone in ZONES_READ
)

#: a small panel of three curves, whose legend sits below its plot as the data of a
#: study does in a dashboard of a model
ZONES_SMALL: Final = Panel(
    id="o2_zones",
    title="oxygen along the lobule",
    y_label="oxygen",
    knobs=(FLOW, O2_IN, UPTAKE),
    curves=(
        PanelCurve(id="[O2_z1]", label="periportal", unit="mmol/l"),
        PanelCurve(id="[O2_z10]", label="midzonal", unit="mmol/l"),
        # a label longer than a row of the legend of a small card, which wraps
        PanelCurve(
            id="[O2_z20]",
            label="pericentral, at the central vein of the lobule",
            unit="mmol/l",
        ),
    ),
    simulation=PanelSimulation(end=120.0, points=120),
)

#: the small panels of the dashboard, thirteen as the machine perfusion has
SMALL: Final = (*READOUTS, ZONES_SMALL)

#: the parts of the dashboard: the small panels and the map last, as the machine
#: perfusion lists them
PARTS: Final = (*(one.id for one in SMALL), LOBULE_MAP.id)

#: the parts of a page whose map is declared in the middle of a row of small
#: panels, which the shell draws after the small panels which fill that row
ORDER_PARTS: Final = (
    "o2_z1",
    "o2_z4",
    LOBULE_MAP.id,
    "o2_z8",
    "o2_z12",
    "o2_z16",
    "atp_z1",
)

#: the project of the dashboard
PROJECT: Final = Project(
    name="dashboard",
    title="Toy perfusion dashboard",
    root=Path(__file__).parent,
    variants={"lobule": MODEL_PATH},
    maps={LOBULE_MAP.id: LOBULE_MAP},
    panels={one.id: one for one in SMALL},
    app=App(
        title="Toy perfusion",
        subtitle="every readout of a perfused lobule on one page",
        pages=(
            AppPage(
                id="dashboard",
                title="Dashboard",
                panels=PARTS,
                shown=PARTS,
                size="small",
                figure=True,
                scenarios=(
                    Scenario(
                        id="reference",
                        label="reference",
                        values={"flow": 1.0, "o2_in": 0.2},
                    ),
                    Scenario(
                        id="low", label="low flow", values={"flow": 0.5, "o2_in": 0.1}
                    ),
                    # an uptake off the ladder of its slider, the longest text of its
                    # readout
                    Scenario(
                        id="measured", label="measured uptake", values={"uptake": 12.35}
                    ),
                ),
                scan=(
                    PageScan(knob="flow", values=(0.5, 1.0, 2.0)),
                    PageScan(knob="o2_in", points=4),
                ),
            ),
            AppPage(id="order", title="Order", panels=ORDER_PARTS, size="small"),
        ),
        figure=AppFigure(
            svg=SETUP_SVG,
            title="Perfusion circuit",
            panels={"liver": (LOBULE_MAP.id,)},
            knobs={"pump": ("flow",), "oxygenator": ("o2_in",)},
            values={"pump": "flow", "oxygenator": "o2_in"},
        ),
    ),
)
