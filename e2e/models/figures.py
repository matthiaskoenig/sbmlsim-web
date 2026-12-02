"""The live figures and the bare dashboard of the end to end tests.

A page of two live figures of one plot each, whose legend is beside the plot in the
figure of the experiment (`legend_position="outside"`), as the figures of a data page of
a model are (the oxygen uptake of the machine perfusion of pkdb_models): in a card of
half a page the legend beside the plot would leave a figure narrower than a phone, so
the element draws the figure at the width of the card with its legend below it. It is
built from the toy lobule of sbmlsim (`examples/panels/lobule.py`) and served by the
service of the end to end tests (`playwright.config.ts`), which puts this directory on
the path of python.

A second page is a dashboard whose every knob a region of its drawing opens, so it has no card
of the knobs and its card of the settings stands alone beside the drawing, which is higher than
the card: the card fits what it holds, centred on the drawing.
"""

from collections.abc import Mapping
from pathlib import Path
from types import MappingProxyType
from typing import Any, ClassVar, Final, override

from examples.panels.lobule import FLOW, O2_IN, SETUP_SVG, LobuleFlow
from examples.panels.lobule_model import MODEL_PATH, ZONES
from sbmlsim.data import Data
from sbmlsim.panel import (
    App,
    AppFigure,
    AppPage,
    ExperimentFigure,
    Panel,
    PanelCurve,
    PanelSimulation,
)
from sbmlsim.plot import Axis, Figure
from sbmlsim.project import Project


class LobuleOnePlot(LobuleFlow):
    """The oxygen of the last zone over a scan of the flow, one plot, its legend beside it."""

    figure_settings: ClassVar[Mapping[str, Any]] = MappingProxyType(
        {"legend_position": "outside"}
    )

    @override
    def figures(self) -> dict[str, Figure]:
        figure = Figure(experiment=self, sid="last_zone")
        plot = figure.create_plots(
            xaxis=Axis("time", unit="min"), yaxis=Axis("oxygen", unit="µmol/l")
        )[0]
        plot.set_title(f"zone {ZONES}")
        time = Data("time", task="task_flows")
        plot.curve(
            x=time,
            y=Data(f"[O2_z{ZONES}]", task="task_flows"),
            over="flow",
            label="oxygen of the last zone",
        )
        plot.curve(
            x=Data("time", dataset="pericentral"),
            y=Data("O2", dataset="pericentral"),
            yerr=Data("O2_sd", dataset="pericentral"),
            label="study of the pericentral zone",
            color="black",
        )
        return {"last_zone": figure}


#: two live figures of the one figure, the cards of a row of a regular page
FIGURES: Final = tuple(
    ExperimentFigure(
        id=f"last_zone_{index}",
        title=f"The last zone, figure {index}",
        subtitle="How does the flow move the oxygen of the last zone?",
        experiment="LobuleOnePlot",
        figure="last_zone",
        knobs=(O2_IN,),
    )
    for index in (1, 2)
)

#: the small panels of the bare dashboard, of the two knobs the drawing opens alone
BARE: Final = tuple(
    Panel(
        id=f"o2_z{zone}",
        title=f"oxygen, zone {zone}",
        y_label="oxygen",
        knobs=(FLOW, O2_IN),
        curves=(PanelCurve(id=f"[O2_z{zone}]", label=f"zone {zone}", unit="mmol/l"),),
        simulation=PanelSimulation(end=120.0, points=120),
    )
    for zone in (1, 4, 8, 12, 16, 20)
)

#: the project of the live figures
PROJECT: Final = Project(
    name="figures",
    title="Toy lobule figures",
    root=Path(__file__).parent,
    variants={"lobule": MODEL_PATH},
    experiments=[LobuleOnePlot],
    live_figures={one.id: one for one in FIGURES},
    panels={one.id: one for one in BARE},
    app=App(
        title="Toy lobule figures",
        subtitle="figures of one plot in cards of half a page",
        pages=(
            AppPage(id="figures", title="Figures", panels=tuple(one.id for one in FIGURES)),
            AppPage(
                id="circuit",
                title="Circuit",
                panels=tuple(one.id for one in BARE),
                shown=tuple(one.id for one in BARE),
                size="small",
                figure=True,
            ),
        ),
        figure=AppFigure(
            svg=SETUP_SVG,
            title="Perfusion circuit",
            panels={},
            knobs={"pump": ("flow",), "oxygenator": ("o2_in",)},
            values={"pump": "flow", "oxygenator": "o2_in"},
        ),
    ),
)
