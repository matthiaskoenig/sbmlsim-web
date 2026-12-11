"""Write the fixture of the prediction band: a panel of midazolam with a fitted log error model.

The declaration and the answer of the panel `po_plasma` as the service of sbmlsim answers them
(`declaration.json`, `answer.json`), which `e2e/prediction.spec.ts` serves to the page in place of
the service of the pin of sbmlsim, which answers no prediction band yet. The model is the
midazolam model of the PEtab example `midazolam_error_model` of sbmlsim-core, whose fitted
parameters carry the distrib uncertainty of the adopted fit, at the oral dose of Mandema1992; the
fitted noise is the log noise `s` of the error groups of its two plasma concentrations at the
nominal values of the example (0.1).

It needs sbmlsim with the prediction bands (sbmlsim#936) and sbmlsim-core 0.82 or later, and the
directory of the example:

    python e2e/fixtures/prediction/midazolam.py \\
        <sbmlsim-core>/apps/petab-dashboard/examples/midazolam_error_model
"""

import json
import shutil
import sys
import tempfile
from pathlib import Path
from typing import override

import pandas as pd
from fastapi.testclient import TestClient

from sbmlsim.fit.error_model import FittedNoise, ObservationNoise
from sbmlsim.panel import Knob, Panel, PanelCurve, PanelSimulation, PanelUncertainty
from sbmlsim.project import Project
from sbmlsim.serve.app import create_app
from sbmlsim.serve.runner import ModelRegistry

HERE = Path(__file__).parent
#: the request the panel sends: the grid of its knob and the draws its declaration states
REQUEST = {"values": {}, "grid": {"dose": 3}, "draws": 32}


#: the fitted noise of the project, set by `project`
NOISE: list[FittedNoise] = []


class NoisyProject(Project):
    """A project whose adopted fit estimated the log noise of the plasma concentrations."""

    @override
    def fitted_noise(self) -> FittedNoise:
        return NOISE[0]


def project(example: Path, root: Path) -> NoisyProject:
    """Get the project of the panel, its model copied into a directory of its own."""
    model = root / "midazolam_body_flat.xml"
    shutil.copy(example / "midazolam_body_flat.xml", model)
    parameters = pd.read_csv(example / "parameters.tsv", sep="\t").set_index(
        "parameterId"
    )
    conditions = pd.read_csv(example / "conditions.tsv", sep="\t")
    preinit = {
        row.targetId: float(row.targetValue)
        for row in conditions[
            conditions.conditionId == "Mandema1992_training__sim1__tc0"
        ].itertuples()
        if row.targetId != "PODOSE_mid"
    }
    panel = Panel(
        id="po_plasma",
        title="Midazolam by mouth, plasma",
        x_label="time",
        y_label="concentration",
        knobs=(
            Knob(
                id="dose",
                label="dose",
                target="PODOSE_mid",
                unit="mg",
                min=2.5,
                max=12.5,
                steps=3,
                default=7.5,
            ),
        ),
        curves=(
            PanelCurve(id="[Cveplasma_mid]", label="midazolam", unit="µM"),
            PanelCurve(id="[Cveplasma_mid1oh]", label="1-hydroxymidazolam", unit="µM"),
        ),
        simulation=PanelSimulation(
            end=8 * 60,
            points=97,
            x_unit="hr",
            preinit=preinit,
            uncertainty=PanelUncertainty(draws=32, max_draws=64, level=0.9, seed=1234),
        ),
    )
    NOISE[:] = [
        FittedNoise(
            entries=tuple(
                (
                    "Mandema1992",
                    f"[Cveplasma_{key}]",
                    ObservationNoise(
                        kind="log",
                        s=float(
                            parameters.loc[f"sigma_s__Cveplasma_{key}", "nominalValue"]
                        ),
                        group=f"Cveplasma_{key}",
                        fit="PK (PEtab example)",
                    ),
                )
                for key in ("mid", "mid1oh")
            )
        )
    ]
    return NoisyProject(
        name="midazolam",
        title="Midazolam with a fitted log error model",
        root=root,
        variants={"default": model},
        panels={panel.id: panel},
    )


#: the project the registry serves, set by `main`
PROJECT: NoisyProject | None = None


def main(example: Path) -> None:
    """Write the declaration and the answer of the panel next to this file."""
    global PROJECT
    with tempfile.TemporaryDirectory() as root:
        PROJECT = project(example, Path(root))
        registry = ModelRegistry.of({"midazolam": f"{__name__}:PROJECT"})
        with TestClient(create_app(registry)) as client:
            route = "/api/models/midazolam/panels/po_plasma"
            declaration = client.get(route)
            declaration.raise_for_status()
            answer = client.post(f"{route}/simulate", json=REQUEST)
            answer.raise_for_status()
    for name, body in (("declaration", declaration.json()), ("answer", answer.json())):
        (HERE / f"{name}.json").write_text(
            json.dumps(body, indent=1) + "\n", encoding="utf-8"
        )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
