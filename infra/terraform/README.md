# Infrastructure Terraform

Provisionne les ressources AWS réelles (S3, SQS, RDS, IAM) qui remplacent le
`docker-compose.yml` local (VersityGW, ElasticMQ, Postgres) pour un environnement
de production.

## Portée volontaire

Ce module couvre exactement ce que le ticket #50 demande : stockage (S3),
file de messages (SQS), base de données (RDS) et accès (IAM). Il ne
provisionne **pas** de calcul (ECS/EC2/Kubernetes) ni de VPC dédié - RDS
utilise le VPC par défaut du compte via des `data source`, pas un réseau créé
ici. À revoir le jour où un vrai environnement de calcul est provisionné.

## Pré-requis

- Un compte AWS avec des identifiants configurés localement (`aws configure`
  ou variables d'environnement `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`)
- Terraform >= 1.5.0

## Utilisation

```bash
cd infra/terraform
terraform init
cp terraform.tfvars.example terraform.tfvars  # puis éditer, ou utiliser TF_VAR_db_password
terraform plan
terraform apply
```

**`terraform apply` crée de vraies ressources AWS facturées.** Relisez le
plan avant de confirmer.

## Après l'apply

Récupérez les valeurs de sortie et reportez-les dans `apps/api/.env` et
`apps/parser/.env` :

```bash
terraform output s3_bucket_name
terraform output sqs_queue_url
terraform output database_url        # sensible, utiliser -raw
terraform output -raw database_url
terraform output -raw aws_secret_access_key
```

Retirez les variables `AWS_ENDPOINT_URL_S3` / `AWS_ENDPOINT_URL_SQS` /
`S3_FORCE_PATH_STYLE` du `.env` une fois sur AWS réel - elles n'existent que
pour pointer vers VersityGW/ElasticMQ en local.

## Nettoyage

```bash
terraform destroy
```

Un snapshot final de la base est pris automatiquement avant suppression
(`skip_final_snapshot = false`), sauf si `deletion_protection` est actif
(cas de `environment = "production"` par défaut - il faudra le désactiver
explicitement avant de pouvoir détruire).
