"""A map panel whose points fail at a setting of a knob, for the end to end tests.

The map panel of the toy lobule of sbmlsim (`examples/panels/lobule.py`) with one more knob, the
oxygen of half the uptake (`Km`), whose choice `singular` is the negative of the oxygen every zone
starts with: the saturation of the uptake, `O2 / (Km + O2)`, divides by zero at the start, so a
run at that choice does not integrate and is a failed point of the answer, never an error. A
page scans the knob, so one of its values fails and the others draw their maps. It is served by
the service of the end to end tests (`playwright.config.ts`), which puts this directory on the
path of python.
"""

from pathlib import Path
from typing import Final

from examples.panels.lobule import FLOW, LOBULE_MAP, O2_IN
from examples.panels.lobule_model import MODEL_PATH
from sbmlsim.panel import App, AppPage, Choice, Knob, PageScan
from sbmlsim.project import Project

#: the oxygen of half the uptake, whose choice `singular` no run integrates
KM: Final = Knob(
    id="km",
    label="oxygen of half the uptake",
    target="Km",
    unit="mmol/l",
    kind="choice",
    default=0.01,
    choices=(
        Choice(label="measured", value=0.01),
        Choice(label="twice", value=0.02),
        # the negative of the oxygen every zone starts with
        Choice(label="singular", value=-0.2),
    ),
)

#: the map panel of the lobule with the knob which fails it
FAILING_MAP: Final = LOBULE_MAP.model_copy(
    update={"id": "failing", "knobs": (FLOW, O2_IN, KM)}
)

#: the project of the failing map
PROJECT: Final = Project(
    name="failing",
    title="A map which fails",
    root=Path(__file__).parent,
    variants={"lobule": MODEL_PATH},
    maps={FAILING_MAP.id: FAILING_MAP},
    app=App(
        title="A map which fails",
        subtitle="the maps of a setting no run integrates",
        pages=(
            AppPage(
                id="map",
                title="Map",
                panels=(FAILING_MAP.id,),
                scan=(PageScan(knob="km", values=(0.01, 0.02, -0.2)),),
            ),
        ),
    ),
)
