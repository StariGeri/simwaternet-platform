GO_SERVICES := gateway auth city

.PHONY: up down test test-unit test-integration test-e2e

# Start the development stack: frontend on localhost:3000, API on localhost:8080
up:
	docker compose up -d --build --wait

# Stop the development stack (data volumes are kept)
down:
	docker compose down

test: test-unit test-integration test-e2e

# Formatting, vet and unit tests of the Go services
test-unit:
	@for s in $(GO_SERVICES); do \
		echo "== $$s"; \
		(cd services/$$s && test -z "$$(gofmt -l .)" && go vet ./... && go test ./...) || exit 1; \
	done

# End-to-end tests against a fresh, isolated stack
test-integration:
	tests/integration/run.sh

# Browser tests against a fresh, isolated stack including the frontend image
test-e2e:
	tests/e2e/run.sh

# --- Kubernetes ------------------------------------------------------------------
# Terraform prepares a cluster: add-ons, namespace, secrets, and in the cloud
# the cluster itself (infra/terraform). A release puts the images of this
# checkout on it (infra/k8s).
#
#   make kind infra-local release-local    # a kind cluster on this machine
#   make infra-cloud release-cloud         # DigitalOcean
#   make release-cloud IDLE=true           # ... sized for hardly any traffic
#   make destroy-cloud                     # ... and everything it costs gone
#   make demo-local, make demo-cloud       # demo accounts with cities and simulations

.PHONY: kind infra-local release-local infra-cloud release-cloud destroy-cloud demo-local demo-cloud

# The version of a release: the commit, plus the time if the checkout has
# uncommitted changes, so that every release rolls out.
ifndef TAG
TAG := $(shell git rev-parse --short HEAD)$(if $(shell git status --porcelain),-$(shell date +%Y%m%d%H%M%S))
endif

KIND_CLUSTER ?= simiem
KUBE_CONTEXT ?= kind-$(KIND_CLUSTER)
MONITORING ?= false
IDLE ?= false
CLOUD := infra/terraform/digitalocean

IMAGES := gateway auth city simulation frontend migrate
WORKLOADS := statefulset/postgres statefulset/timescaledb statefulset/redis \
	deployment/auth deployment/city deployment/simulation deployment/simulation-worker \
	deployment/gateway deployment/frontend

# Rolls out the images $(REPOSITORY):<name>-$(TAG) with the overlay
# $(OVERLAY), through $(KUBECTL); with IDLE=true sized for hardly any traffic
# (infra/k8s/components/idle). The migrate job of the previous release is
# deleted first, because a Job cannot be changed. Order is not scripted: the
# job waits for the databases, every service waits for the schema of its
# release.
define ROLLOUT
	@mkdir -p infra/k8s/.render
	@{ echo "resources: [../overlays/$(OVERLAY)]"; \
	  $(if $(filter true,$(IDLE)),echo "components: [../components/idle]";) \
	  echo "images:"; \
	  $(foreach image,$(IMAGES),echo "  - {name: simiem/$(image), newName: $(REPOSITORY), newTag: $(image)-$(TAG)}";) \
	} > infra/k8s/.render/kustomization.yaml
	$(KUBECTL) -n simiem delete job migrate --ignore-not-found
	$(KUBECTL) apply -k infra/k8s/.render
	$(KUBECTL) -n simiem wait --for=condition=complete job/migrate --timeout=420s
	$(KUBECTL) -n simiem logs job/migrate
	for workload in $(WORKLOADS); do $(KUBECTL) -n simiem rollout status $$workload --timeout=420s || exit 1; done
endef

# A cluster on this machine
kind:
	kind get clusters | grep -qx $(KIND_CLUSTER) || kind create cluster --name $(KIND_CLUSTER) --wait 120s

# The add-ons, namespace and secrets of a local cluster (MONITORING=true: with Prometheus and Grafana)
infra-local:
	terraform -chdir=infra/terraform/local init -input=false
	terraform -chdir=infra/terraform/local apply -input=false -auto-approve \
		-var kube_context=$(KUBE_CONTEXT) -var monitoring=$(MONITORING)

# Build the images into this machine's store and roll them out.
# For a cluster that is not kind (OrbStack): KIND_CLUSTER= KUBE_CONTEXT=orbstack
release-local: REPOSITORY := simiem
release-local: OVERLAY := local
release-local: KUBECTL := kubectl --context $(KUBE_CONTEXT)
release-local:
	REPOSITORY=$(REPOSITORY) TAG=$(TAG) docker buildx bake --load
	$(if $(KIND_CLUSTER),kind load docker-image --name $(KIND_CLUSTER) $(foreach image,$(IMAGES),$(REPOSITORY):$(image)-$(TAG)))
	$(ROLLOUT)

# The registry, the cluster and everything in it but the system itself.
# LOAD_NODE=true adds the load generator's node, LOAD_NODE=false removes it.
infra-cloud: export DIGITALOCEAN_TOKEN = $(shell doctl auth token)
infra-cloud:
	terraform -chdir=$(CLOUD) init -input=false
	terraform -chdir=$(CLOUD) apply -input=false $(if $(LOAD_NODE),-var load_node=$(LOAD_NODE))

# Build the images for the nodes' CPU type, push them to the registry and roll them out
release-cloud: REPOSITORY = $(shell terraform -chdir=$(CLOUD) output -raw repository)
release-cloud: OVERLAY := digitalocean
release-cloud: KUBECTL := kubectl --kubeconfig $(CLOUD)/kubeconfig
release-cloud:
	doctl registry login
	REPOSITORY=$(REPOSITORY) TAG=$(TAG) docker buildx bake --push --set '*.platform=linux/amd64'
	$(ROLLOUT)
	@echo "public address: $$($(KUBECTL) -n simiem get gateway public -o jsonpath='{.status.addresses[0].value}')"

# Everything in the cloud, deleted: the system with its data, the cluster, the
# registry with its images. Shows what will go and asks first.
destroy-cloud: export DIGITALOCEAN_TOKEN = $(shell doctl auth token)
destroy-cloud:
	terraform -chdir=$(CLOUD) destroy -input=false

# Demo accounts with cities, shares and simulations, through the API
# (infra/k8s/demo.py). Run again, it adds only what is missing.
DEMO_PYTHON := tests/integration/.venv/bin/python
demo-local: KUBECTL := kubectl --context $(KUBE_CONTEXT)
demo-cloud: KUBECTL := kubectl --kubeconfig $(CLOUD)/kubeconfig
demo-local demo-cloud:
	@[ -x $(DEMO_PYTHON) ] || python3 -m venv tests/integration/.venv
	@$(DEMO_PYTHON) -m pip install --quiet --disable-pip-version-check -r tests/integration/requirements.txt
	KUBECTL="$(KUBECTL)" $(DEMO_PYTHON) -u infra/k8s/demo.py
