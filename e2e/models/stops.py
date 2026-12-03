"""The named stops of the sliders of the end to end tests.

A page of two small panels which share three knobs, so the shell draws them in its card:
the flow of the toy lobule, whose scan the slider marks, a constant of half the uptake whose
stops are as dense as the warm ischemia times of the studies of the machine perfusion of
pkdb_models (nine stops within a sixth of the slider), which the select of the stops names,
and the ATP turnover whose stops are named in words and lie far enough apart to be ticks of
their own, whose labels are thinned where they do not all fit. It is built from the toy lobule
of sbmlsim (`examples/panels/lobule.py`) and served by the service of the end to end tests
(`playwright.config.ts`), which puts this directory on the path of python.
"""

from pathlib import Path
from typing import Final

from examples.panels.lobule import FLOW
from examples.panels.lobule_model import MODEL_PATH
from sbmlsim.panel import (
    App,
    AppPage,
    Choice,
    Knob,
    PageScan,
    Panel,
    PanelCurve,
    PanelSimulation,
)
from sbmlsim.project import Project

#: the oxygen of half the uptake, with stops as dense as the warm ischemia times of the studies
#: of the machine perfusion
DENSE: Final = Knob(
    id="km",
    label="oxygen of half the uptake",
    target="Km",
    unit="µM",
    min=0.0,
    max=90.0,
    steps=45,
    default=31.0,
    choices=tuple(
        Choice(label=f"{value:g} µM", value=value)
        for value in (21.17, 29.5, 31.0, 31.5, 31.67, 32.4, 33.0, 35.33, 36.33)
    ),
)

#: the ATP turnover, with stops named in words a target of a pointer apart
SPREAD: Final = Knob(
    id="kdeg",
    label="ATP turnover",
    target="kdeg",
    unit="1/min",
    min=0.0,
    max=0.9,
    steps=18,
    default=0.3,
    choices=(
        Choice(label="none at all", value=0.0),
        Choice(label="short turnover", value=0.15),
        Choice(label="typical turnover", value=0.3),
        Choice(label="long turnover", value=0.6),
    ),
)

#: the knobs the panels share
KNOBS: Final = (FLOW, DENSE, SPREAD)

#: two small panels which share the knobs, the oxygen and the ATP of the first zone
PANELS: Final = tuple(
    Panel(
        id=f"{species.lower()}_stops",
        title=f"{label}, zone 1",
        y_label=label,
        knobs=KNOBS,
        curves=(PanelCurve(id=f"[{species}_z1]", label="zone 1", unit="mmol/l"),),
        simulation=PanelSimulation(end=60.0, points=60),
    )
    for species, label in (("O2", "oxygen"), ("ATP", "ATP"))
)

#: the project of the stops
PROJECT: Final = Project(
    name="stops",
    title="Stops of a slider",
    root=Path(__file__).parent,
    variants={"lobule": MODEL_PATH},
    panels={one.id: one for one in PANELS},
    app=App(
        title="Stops of a slider",
        subtitle="dense stops in a select, stops apart as ticks",
        pages=(
            AppPage(
                id="stops",
                title="Stops",
                panels=tuple(one.id for one in PANELS),
                size="small",
                scan=(PageScan(knob="flow", values=(0.5, 1.0, 2.0)),),
            ),
        ),
    ),
)
