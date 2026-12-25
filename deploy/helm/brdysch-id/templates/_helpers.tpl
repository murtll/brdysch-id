{{- define "brdysch-id.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "brdysch-id.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "brdysch-id.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "brdysch-id.labels" -}}
helm.sh/chart: {{ include "brdysch-id.chart" . }}
{{ include "brdysch-id.selectorLabels" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "brdysch-id.selectorLabels" -}}
app.kubernetes.io/name: {{ include "brdysch-id.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "brdysch-id.serverName" -}}
{{- printf "%s-server" (include "brdysch-id.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "brdysch-id.clientName" -}}
{{- printf "%s-client" (include "brdysch-id.fullname" .) | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "brdysch-id.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "brdysch-id.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{- define "brdysch-id.managedDbSecret" -}}
{{- if and (not .Values.database.url) (not .Values.database.existingSecret) (not .Values.database.passwordSecret) .Values.database.password }}true{{- end }}
{{- end }}

{{- define "brdysch-id.dbPasswordSecretName" -}}
{{- default (printf "%s-database" (include "brdysch-id.fullname" .)) .Values.database.passwordSecret }}
{{- end }}

{{- define "brdysch-id.databaseUrl" -}}
{{- $auth := "$(DATABASE_USER)" -}}
{{- if or .Values.database.password .Values.database.passwordSecret -}}
{{- $auth = "$(DATABASE_USER):$(DATABASE_PASSWORD)" -}}
{{- end -}}
{{- $url := printf "postgres://%s@%s:%v/%s" $auth .Values.database.host .Values.database.port .Values.database.name -}}
{{- with .Values.database.sslMode -}}
{{- $url = printf "%s?sslmode=%s" $url . -}}
{{- end -}}
{{- $url -}}
{{- end }}
