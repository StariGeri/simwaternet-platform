# The images of one release, built together: docker buildx bake
#
# Every image goes into one repository and is told apart by its tag,
# REPOSITORY:<name>-TAG, because registries price and limit by the number of
# repositories. The Makefile sets both (make release-local, make release-cloud).

variable "REPOSITORY" {
  default = "simiem"
}

variable "TAG" {
  default = "dev"
}

group "default" {
  targets = ["gateway", "auth", "city", "simulation", "frontend", "migrate"]
}

target "gateway" {
  context = "services/gateway"
  tags    = ["${REPOSITORY}:gateway-${TAG}"]
}

target "auth" {
  context = "services/auth"
  tags    = ["${REPOSITORY}:auth-${TAG}"]
}

target "city" {
  context = "services/city"
  tags    = ["${REPOSITORY}:city-${TAG}"]
}

# The API and the workers: the same image, started differently.
target "simulation" {
  context = "services/simulation"
  tags    = ["${REPOSITORY}:simulation-${TAG}"]
}

target "frontend" {
  context = "frontend"
  tags    = ["${REPOSITORY}:frontend-${TAG}"]
}

# The schema changes (infra/migrations), applied by the migrate job.
target "migrate" {
  context = "infra/migrations"
  tags    = ["${REPOSITORY}:migrate-${TAG}"]
}
