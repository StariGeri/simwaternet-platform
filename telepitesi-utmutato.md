# Telepítési útmutató

A rendszer három környezetben futtatható: lokálisan Docker Compose-zal, egy helyi Kubernetes-clusteren (kind) és a DigitalOcean menedzselt Kubernetes-szolgáltatásán. A parancsokat a repository gyökeréből kell kiadni.

## 1. Lokális futtatás Docker Compose-zal

Ez a legegyszerűbb és leggyorsabb mód a rendszer kipróbálására. Docker kell hozzá (Compose-zal), a kulcspár előállításához pedig `openssl`.

Először a `.env.example` fájlt kell `.env` néven lemásolni, majd ebben létrehozni a JWT-kulcspárt (`JWT_PRIVATE_KEY`, `JWT_PUBLIC_KEY`). Az alábbi parancsok elvégzik a másolást, és a két helykitöltő sort a generált kulcsokra cserélik. A .env fájl gitignore alatt van.

```bash
cp .env.example .env
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out private.pem
openssl rsa -in private.pem -pubout -out public.pem
one_line() { awk 'BEGIN { ORS = "\\n" } { print }' "$1"; }
grep -v '^JWT_' .env > .env.tmp && mv .env.tmp .env
{ echo "JWT_PRIVATE_KEY=\"$(one_line private.pem)\""; echo "JWT_PUBLIC_KEY=\"$(one_line public.pem)\""; } >> .env
rm private.pem public.pem
```

Ezután a rendszer egy paranccsal indul:

```bash
make up        # vagy: docker compose up -d --build --wait
make down      # leállítás
```

- frontend: http://localhost:3000
- API gateway: http://localhost:8080
- adminisztrátor: `admin@simiem.local` / `admin123`. Ez alapértelmezett érték a `docker-compose.yml` fájlban, az `ADMIN_EMAIL` és az `ADMIN_PASSWORD` változóval felülírható.

Az adatbázis sémáját az `infra/migrations/` adja. Minden induláskor lefut egy `migrate` szolgáltatás, amely alkalmazza a hiányzó migrációkat, így egy új és egy meglévő adatkötet is a jelenlegi sémára kerül. A futtató gépen használt portok a `FRONTEND_PORT`, `GATEWAY_PORT`, `POSTGRES_PORT`, `TIMESCALE_PORT` és `REDIS_PORT` változóval módosíthatók.

## 2. Helyi Kubernetes-cluster (kind)

Szükséges eszközök: Docker, [kind](https://kind.sigs.k8s.io/), `kubectl`, Terraform (1.10 vagy újabb) és `make`. A kiadás az image-eket a commit azonosítójával címkézi, ezért a mappának git repositorynak kell lennie.

```bash
make kind             # "simiem" nevű kind cluster ezen a gépen
make infra-local      # Terraform: add-onok, namespace, secretek
make release-local    # image-ek felépítése, betöltése a clusterbe, kihelyezés, várakozás
```
Az első futás 15–30 percig is eltarthat, mert ekkor töltődnek le az add-onok, és ekkor épülnek fel az image-ek. Ha a `make release-local` a `migrate` jobra várva időtúllépéssel leáll, elég újra lefuttatni.

A helyi clusternek nincs publikus címe, a rendszer port-forwarddal érhető el:

```bash
kubectl -n simiem port-forward svc/frontend 3000:3000
kubectl -n simiem port-forward svc/gateway 8080:8080
```

Az adminisztrátor bejelentkezési adatai helyi clusteren is `admin@simiem.local` / `admin123`.

További lehetőségek:

```bash
infra/k8s/verify.sh                   # a telepítés ellenőrzése a kubectl aktuális kontextusán
make demo-local                       # demófiókok létrehozása városokkal, megosztásokkal és szimulációkkal
make infra-local MONITORING=true      # Prometheus és Grafana is települ
kind delete cluster --name simiem     # a cluster törlése
```

Néhány helyi cluster (például az OrbStack) nem érvényesíti a hálózati szabályokat, ott az ellenőrzés így futtatható: `SKIP_ISOLATION=1 infra/k8s/verify.sh`. Más helyi clusterhez a kontextust kell megadni: `make infra-local release-local KUBE_CONTEXT=orbstack KIND_CLUSTER=`. A cluster törlése után az `infra/terraform/local/terraform.tfstate` fájlt is törölni kell.

A telepítés ellenőrzéséhez (`infra/k8s/verify.sh`) és a demóadatokhoz (`make demo-local`) Python 3 is szükséges, a `verify.sh` böngészős tesztjeihez pedig Node.js és npm. A böngészős tesztek az első futáskor letöltik a Chromium böngészőt.

## 3. DigitalOcean

A felhős környezet publikus HTTPS-bejáratot, több node-ot és automatikus skálázást kap, Prometheus és Grafana figyeli. Szükséges hozzá egy DigitalOcean-fiók, a [doctl](https://docs.digitalocean.com/reference/doctl/) parancssori eszköz, Terraform, `kubectl`, Docker és egy saját domain, amelyhez két hosztnév állítható be.

Az első telepítés előtt két fájlt kell a saját környezethez igazítani:

- `infra/terraform/digitalocean/terraform.tfvars`: a registry neve (`registry_name`, most helykitöltő), a régió, a node-ok mérete és száma.
- `infra/k8s/overlays/digitalocean/kustomization.yaml`: a két publikus hosztnév. Az `app.example.org` a felület, az `api.example.org` az API helykitöltője.

A telepítés:

```bash
doctl auth init          # egyszer; a Terraform ugyanezt a bejelentkezést használja
make infra-cloud         # terraform apply: registry, cluster, add-onok, secretek
make release-cloud       # image-ek felépítése és feltöltése, kihelyezés; a végén kiírja a publikus címet
```

A `make infra-cloud` kiírja a tervezett változtatásokat, majd megáll, és megerősítésre vár: a **yes** beírása után folytatja. Ugyanígy megerősítést kér a `make destroy-cloud` is.

A `make release-cloud` által kiírt címre kell irányítani a két hosztnév DNS-rekordját. Amint a nevek erre a címre mutatnak, a cert-manager magától tanúsítványt kér a Let's Encrypttől.

A hozzáférési adatok a Terraform kimenetéből olvashatók ki:

```bash
terraform -chdir=infra/terraform/digitalocean output -raw admin_email
terraform -chdir=infra/terraform/digitalocean output -raw admin_password
export KUBECONFIG=$(terraform -chdir=infra/terraform/digitalocean output -raw kubeconfig)    # kubectl a felhős clusterhez
```

További lehetőségek:

```bash
make demo-cloud                  # demófiókok; jelszavaik: terraform ... output -json demo_accounts
make release-cloud IDLE=true     # kis forgalomra méretezett kiadás, kevesebb node-dal
make destroy-cloud               # a teljes felhős környezet törlése, az adatokkal együtt
```

A felhős környezet óradíjas, a `make destroy-cloud` mindent eltávolít. A Terraform állapotfájlja (`infra/terraform/digitalocean/terraform.tfstate`) és a mellette létrejövő `kubeconfig` fájlokat nem követi a git. Az állapotfájl tartalmazza a generált titkokat, ezért biztonságos helyen kell tárolni.
