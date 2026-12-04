"""The patterns of the apps of pkdb_models which the end to end tests reproduce.

Two pages of panels of the HCTZ example of sbmlsim (`examples/panels/hctz.py`):

- `plasma`: the plasma concentration of a single oral dose under the means and standard
  deviations of Patel 1984 (Fig. 1, 25 mg tablet), whose bar at 36 h reaches below 0 (4.6 ± 5.2
  ng/ml), as the bars of the rapamycin app of pkdb_models do. The curve starts at 0 and no mean is
  negative, so the linear value axis starts at 0 and the bar is cut there.
- `doses`: two small panels which share three dose knobs in mg, so the shell draws them in its
  card: the oral dose of the creatinine app of pkdb_models, whose stops are labelled to three
  significant digits of values which are not round (`2200 mg` at 2197.955079 mg) up to its maximum,
  the intravenous dose whose stops are round (`3000 mg`), and the oral dose as pkpdsim labelled it
  before 0.62.2, to six significant digits (`2197.96 mg`), whose labels are wide.

Three more projects have the tab rows of three apps of pkdb_models, the titles of their pages
over the panels of `plasma`: `CREATININE` (`Dose`, `Dosing protocol`, `Renal impairment`), `ICG`
(`ICG liver function test`, `Risk after hepatectomy`) and `RAPAMYCIN` (five pages, `Dose and food`
to `Whole-body model`). On a phone their titles are wider than the app, so the row scrolls, every
title on one line (sbmlsim-web 0.14.3).

They are served by the service of the end to end tests (`playwright.config.ts`), which puts this
directory on the path of python.
"""

from typing import Final

from examples.hctz_fitting import MODEL_PATH
from examples.panels.hctz import DOSE_RANGE, MR_HCTZ, PROJECT as HCTZ
from sbmlsim.panel import (
    App,
    AppPage,
    Choice,
    Knob,
    Panel,
    PanelCurve,
    PanelData,
    PanelSimulation,
)
from sbmlsim.project import Project

#: two days of a single dose in hours
SIMULATION: Final = PanelSimulation(
    end=48 * 60.0,
    points=100,
    x_unit="hr",
    preinit={"PODOSE_hctz": 0.0, "IVDOSE_hctz": 0.0, "BW": 75.0},
)

#: the plasma concentration of 25 mg under the means and standard deviations of Patel 1984
PLASMA: Final = Panel(
    id="plasma",
    title="Plasma concentration",
    subtitle="hydrochlorothiazide in plasma after an oral dose",
    x_label="time",
    y_label="plasma concentration",
    knobs=(DOSE_RANGE,),
    curves=(PanelCurve(id="[Cve_hctz]", label="plasma", unit="uM"),),
    data=(
        PanelData(
            id="patel1984_25_tab",
            label="Patel 1984 (25 mg, tablet)",
            curve="[Cve_hctz]",
            dataset="Patel1984_Fig1",
            x="time",
            y="mean",
            yerr="mean_sd",
            sel={"label": "hctz25_tab"},
            conversion=MR_HCTZ,
        ),
    ),
    simulation=SIMULATION,
)

#: the stops of the oral dose of the creatinine app, the values of a dose per body weight
CREATININE_STOPS: Final = (
    2197.955079,
    4395.910158,
    8791.820315,
    13187.730473,
    17583.64063,
)

#: the oral dose of the creatinine app: stops of three significant digits up to its maximum
ORAL: Final = Knob(
    id="oral",
    label="oral dose (tablet)",
    icon="pill",
    target="PODOSE_hctz",
    unit="mg",
    min=0.0,
    max=17583.64063,
    steps=5,
    default=4395.910158,
    choices=tuple(
        Choice(label=f"{float(f'{value:.3g}'):g} mg", value=value)
        for value in CREATININE_STOPS
    ),
)

#: the intravenous dose, whose stops are round
INTRAVENOUS: Final = Knob(
    id="iv",
    label="intravenous dose",
    icon="pill",
    target="IVDOSE_hctz",
    unit="mg",
    min=0.0,
    max=6000.0,
    steps=5,
    default=0.0,
    choices=tuple(
        Choice(label=f"{value:g} mg", value=value) for value in (3000, 5000, 6000)
    ),
)

#: the oral dose as pkpdsim labelled it before 0.62.2, to six significant digits
WIDE: Final = ORAL.model_copy(
    update={
        "id": "wide",
        "label": "oral dose (six digits)",
        "choices": tuple(
            Choice(label=f"{value:.6g} mg", value=value) for value in CREATININE_STOPS
        ),
    }
)

#: two small panels which share the dose knobs
DOSES: Final = tuple(
    Panel(
        id=f"doses_{name}",
        title=title,
        y_label=title,
        knobs=(ORAL, INTRAVENOUS, WIDE),
        curves=(PanelCurve(id=curve, label=name, unit=unit),),
        simulation=SIMULATION,
    )
    for name, title, curve, unit in (
        ("plasma", "plasma concentration", "[Cve_hctz]", "uM"),
        ("urine", "amount in the urine", "Aurine_hctz", "umol"),
    )
)

#: the project of the patterns of the apps, which the service serves
PROJECT: Final[Project] = HCTZ.replace(
    variants={"default": MODEL_PATH},
    panels={one.id: one for one in (PLASMA, *DOSES)},
    app=App(
        title="Patterns of the apps",
        subtitle="the value axis of a quantity which is not negative, the ticks of dose stops",
        pages=(
            AppPage(id="plasma", title="Plasma", panels=("plasma",)),
            AppPage(
                id="doses",
                title="Doses",
                panels=tuple(one.id for one in DOSES),
                size="small",
            ),
        ),
    ),
)


def tab_project(title: str, pages: tuple[str, ...]) -> Project:
    """Get a project whose app has the tab row of an app of pkdb_models.

    Args:
        title: the title of the app
        pages: the titles of its pages, each a page of the panel `plasma`

    Returns:
        the project, the panels of `PROJECT` with an app of these pages
    """
    return PROJECT.replace(
        app=App(
            title=title,
            subtitle="the tab row of an app of pkdb_models",
            pages=tuple(
                AppPage(id=f"page{index}", title=one, panels=("plasma",))
                for index, one in enumerate(pages)
            ),
        ),
    )


#: the tab row of the creatinine app of pkdb_models
CREATININE: Final[Project] = tab_project(
    "Creatinine PBPK model", ("Dose", "Dosing protocol", "Renal impairment")
)

#: the tab row of the indocyanine green app of pkdb_models
ICG: Final[Project] = tab_project(
    "Indocyanine green", ("ICG liver function test", "Risk after hepatectomy")
)

#: the tab row of the rapamycin app of pkdb_models
RAPAMYCIN: Final[Project] = tab_project(
    "Rapamycin",
    (
        "Dose and food",
        "CYP3A and drugs",
        "Liver and kidney",
        "Repeated doses",
        "Whole-body model",
    ),
)
