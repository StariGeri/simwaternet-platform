# SimWaterNet platform

A rendszer a korábbi, SIM-IEM néven fejlesztett prototípus újraépítése, ezért a kódban és a beállításokban több helyen még ez a név szerepel (például `simiem`). A korábbi egyetlen Python webalkalmazás volt, amely a szimulációt a kérésen belül számolta, fiókok nélkül, egy gépen. Az új rendszer kis szolgáltatásokból áll, és Kubernetesen a terheléssel együtt skálázódik: több kérésnél több szolgáltatáspéldány, több szimulációnál több worker, és ha ezek már nem férnek el, több node.

## A dolgozat

Ez a repository a következő BSc szakdolgozat forráskódja:

> Starosta Gergő Bence: Vízhálózat-szimulációs platform átalakítása felhőnatív mikroszolgáltatás-architektúrára. Budapesti Műszaki és Gazdaságtudományi Egyetem, Villamosmérnöki és Informatikai Kar, Automatizálási és Alkalmazott Informatikai Tanszék, 2026. Konzulens: Dr. Forstner Bertalan.

A szimulátor és a városgenerátor (`services/simulation/buildings_consumption_simulator`, `services/simulation/procedural_city_generator`) a korábbi rendszerből származik,amely közös munka volt. Leírása: Molnár, B., Starosta, G.: *SimWaterNet: A Physics-Based Simulation Framework for Training Temporal Fusion Transformers for Water Network Anomaly Prediction*, Proceedings of the Automation and Applied Computer Science Workshop 2025 (AACS'25). A dolgozat ezekre épít: újraírás nélkül, szolgáltatásként kerültek be a platformba.

## A repository felépítése

```
services/
  gateway/        Go: API gateway
  auth/           Go: fiókok és tokenek
  city/           Go: városok, hálózatok, megosztás
  simulation/     Python: a job API (main.py, routers/), a worker (worker/) és a szimulációs kód
frontend/         Next.js felület
infra/
  migrations/     a két adatbázis sémája (dbmate), külön "migrate" image-ben
  k8s/            Kubernetes manifestek (Kustomize), a telepítés ellenőrzése (verify.sh)
  terraform/      a cluster és az add-onok: helyi (kind) és DigitalOcean
tests/
  integration/    a backend tesztjei a gatewayen keresztül (pytest)
  e2e/            a fő felhasználói út böngészőben (Playwright)
experiments/load/ a terheléses mérések eszközei (k6, Python)
measurements/     a felhőben mért eredmények: táblázatok és grafikonok
docker-compose.yml, Makefile, .github/workflows/ci.yml
```

## Telepítés és futtatás

A rendszer helyben Docker Compose-zal, helyi Kubernetes-clusteren (kind) és a DigitalOceanen is futtatható. A lépéseket a [telepitesi-utmutato.md](telepitesi-utmutato.md) írja le.

## Tesztek

| szint | mit ellenőriz | hol | futtatás |
|-------|---------------|-----|----------|
| unit | egy Go szolgáltatás útvonalai és hozzáférési szabályai, hálózat és adatbázis nélkül | `services/{gateway,auth,city}/` | `make test-unit` |
| unit | a simulation szolgáltatás kapacitáskorlátja | `services/simulation/tests/` | `cd services/simulation && python -m pytest tests` |
| integrációs | a teljes backend a gatewayen át, ahogy egy API kliens látja | `tests/integration/` | `make test-integration` |
| böngészős | a fő felhasználói út valódi böngészőben, a kihelyezett frontend image ellen | `tests/e2e/` | `make test-e2e` |
| Kubernetes | izoláció, publikus bejárat, API, böngészős út, autoscaling, worker kiesése, takarítás, monitoring egy futó clusteren | `infra/k8s/verify.sh` | `infra/k8s/verify.sh` |

Az integrációs és a böngészős tesztek saját, izolált példányt indítanak a rendszerből, és a végén eltávolítják. A CI (`.github/workflows/ci.yml`) minden pull requestre és a `main` branchre érkező pushra lefuttatja mindet, a frontend lintjével, típusellenőrzésével és buildjével, a Terraform validálásával, és a rendszert egy kind clusterre telepítve a Kubernetes ellenőrzésekkel együtt.

## Mérések

A terhelést a DigitalOcean clusteren mértem, 2026 novemberében (`experiments/load/api.sh`: terheléses tesztelés k6-tal, `experiments/load/jobs.sh`: szimulációs áteresztőképesség a workerek számának függvényében). Az eredmények táblázatai és grafikonjai a `measurements/` mappában vannak. A részletes elemzés a dolgozat 7. fejezetében van.
