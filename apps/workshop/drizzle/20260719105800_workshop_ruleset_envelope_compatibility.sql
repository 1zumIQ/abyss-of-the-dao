-- Ordinary versioned Envelopes accept same-version additive root and data
-- fields. Rule members remain strict because they define executable code
-- identities and the canonical ruleset manifest.
CREATE OR REPLACE FUNCTION "workshop_guard_validation_ruleset"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	descriptor_rules jsonb;
	member_count integer;
BEGIN
	IF TG_OP = 'INSERT' THEN
		IF NEW.sealed_at IS NOT NULL THEN
			RAISE EXCEPTION 'Workshop validation rulesets must be assembled before sealing'
				USING ERRCODE = '23514';
		END IF;
		IF NOT ((
			jsonb_typeof(NEW.descriptor_envelope) = 'object'
			AND NEW.descriptor_envelope ?& ARRAY['schemaVersion', 'data']
			AND NEW.descriptor_envelope -> 'schemaVersion' = '1'::jsonb
			AND jsonb_typeof(NEW.descriptor_envelope -> 'data') = 'object'
			AND (NEW.descriptor_envelope -> 'data')
				?& ARRAY['rulesetVersion', 'manifestHash', 'rules']
			AND jsonb_typeof(NEW.descriptor_envelope #> '{data,rulesetVersion}') = 'string'
			AND NEW.descriptor_envelope #>> '{data,rulesetVersion}' = NEW.ruleset_version
			AND jsonb_typeof(NEW.descriptor_envelope #> '{data,manifestHash}') = 'string'
			AND NEW.descriptor_envelope #>> '{data,manifestHash}' = NEW.manifest_hash
			AND jsonb_typeof(NEW.descriptor_envelope #> '{data,rules}') = 'array'
			AND jsonb_array_length(NEW.descriptor_envelope #> '{data,rules}') > 0
		) IS TRUE) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor does not match its identity'
				USING ERRCODE = '23514';
		END IF;

		descriptor_rules := NEW.descriptor_envelope #> '{data,rules}';
		IF EXISTS (
			SELECT 1
			FROM jsonb_array_elements(descriptor_rules) WITH ORDINALITY AS item(value, position)
			WHERE CASE
				WHEN jsonb_typeof(item.value) IS DISTINCT FROM 'object' THEN TRUE
				ELSE NOT ((
					item.value ?& ARRAY[
						'ordinal', 'ruleId', 'ruleVersion', 'definitionHash', 'severity', 'target'
					]
					AND item.value - ARRAY[
						'ordinal', 'ruleId', 'ruleVersion', 'definitionHash', 'severity', 'target'
					] = '{}'::jsonb
					AND jsonb_typeof(item.value -> 'ordinal') = 'number'
					AND item.value ->> 'ordinal' ~ '^(0|[1-9][0-9]*)$'
					AND (item.value ->> 'ordinal')::numeric = item.position - 1
					AND jsonb_typeof(item.value -> 'ruleId') = 'string'
					AND char_length(item.value ->> 'ruleId') BETWEEN 1 AND 128
					AND item.value ->> 'ruleId'
						~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$'
					AND jsonb_typeof(item.value -> 'ruleVersion') = 'string'
					AND char_length(item.value ->> 'ruleVersion') BETWEEN 1 AND 64
					AND item.value ->> 'ruleVersion' ~ '^[a-z0-9][a-z0-9._-]*$'
					AND jsonb_typeof(item.value -> 'definitionHash') = 'string'
					AND item.value ->> 'definitionHash' ~ '^[0-9a-f]{64}$'
					AND jsonb_typeof(item.value -> 'severity') = 'string'
					AND item.value ->> 'severity' IN ('error', 'warning', 'info')
					AND jsonb_typeof(item.value -> 'target') = 'string'
					AND item.value ->> 'target' IN (
						'snapshot', 'package', 'version', 'entries',
						'relations', 'resources', 'archive'
					)
				) IS TRUE)
			END
		) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor contains an invalid rule identity'
				USING ERRCODE = '23514';
		END IF;
		IF (
			SELECT count(*) <> count(DISTINCT item.value ->> 'ruleId')
			FROM jsonb_array_elements(descriptor_rules) AS item(value)
		) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor repeats a rule identity'
				USING ERRCODE = '23514';
		END IF;
		IF EXISTS (
			SELECT 1
			FROM jsonb_array_elements(descriptor_rules) AS item(value)
			LEFT JOIN workshop_validation_rules AS rule
				ON rule.rule_id = item.value ->> 'ruleId'
				AND rule.rule_version = item.value ->> 'ruleVersion'
				AND rule.definition_hash = item.value ->> 'definitionHash'
			WHERE rule.rule_id IS NULL
		) THEN
			RAISE EXCEPTION 'Workshop validation ruleset descriptor references an unknown rule identity'
				USING ERRCODE = '23514';
		END IF;
		RETURN NEW;
	END IF;
	IF TG_OP = 'DELETE' THEN
		RAISE EXCEPTION 'Workshop validation rulesets are permanent'
			USING ERRCODE = '23514';
	END IF;
	IF OLD.sealed_at IS NOT NULL
		OR NEW.ruleset_version IS DISTINCT FROM OLD.ruleset_version
		OR NEW.manifest_hash IS DISTINCT FROM OLD.manifest_hash
		OR NEW.descriptor_envelope IS DISTINCT FROM OLD.descriptor_envelope
		OR NEW.registered_at IS DISTINCT FROM OLD.registered_at
		OR NEW.sealed_at IS NULL THEN
		RAISE EXCEPTION 'Workshop validation ruleset identity is immutable'
			USING ERRCODE = '23514';
	END IF;

	IF NEW.descriptor_envelope ->> 'schemaVersion' IS DISTINCT FROM '1'
		OR NEW.descriptor_envelope #>> '{data,rulesetVersion}'
			IS DISTINCT FROM NEW.ruleset_version
		OR NEW.descriptor_envelope #>> '{data,manifestHash}'
			IS DISTINCT FROM NEW.manifest_hash
		OR jsonb_typeof(NEW.descriptor_envelope #> '{data,rules}')
			IS DISTINCT FROM 'array' THEN
		RAISE EXCEPTION 'Workshop validation ruleset descriptor does not match its identity'
			USING ERRCODE = '23514';
	END IF;
	descriptor_rules := NEW.descriptor_envelope #> '{data,rules}';
	SELECT count(*)::integer INTO member_count
	FROM workshop_validation_ruleset_rules AS member
	WHERE member.ruleset_version = NEW.ruleset_version;
	IF member_count = 0 OR member_count <> jsonb_array_length(descriptor_rules) THEN
		RAISE EXCEPTION 'Workshop validation ruleset descriptor membership is incomplete'
			USING ERRCODE = '23514';
	END IF;
	IF EXISTS (
		SELECT 1
		FROM jsonb_array_elements(descriptor_rules) WITH ORDINALITY AS item(value, position)
		LEFT JOIN workshop_validation_ruleset_rules AS member
			ON member.ruleset_version = NEW.ruleset_version
			AND member.ordinal = item.position - 1
			AND member.rule_id = item.value ->> 'ruleId'
			AND member.rule_version = item.value ->> 'ruleVersion'
			AND member.severity::text = item.value ->> 'severity'
			AND member.target = item.value ->> 'target'
		LEFT JOIN workshop_validation_rules AS rule
			ON rule.rule_id = member.rule_id
			AND rule.rule_version = member.rule_version
			AND rule.definition_hash = item.value ->> 'definitionHash'
		WHERE jsonb_typeof(item.value) IS DISTINCT FROM 'object'
			OR (item.value ->> 'ordinal')::integer IS DISTINCT FROM item.position - 1
			OR member.ruleset_version IS NULL
			OR rule.rule_id IS NULL
	) THEN
		RAISE EXCEPTION 'Workshop validation ruleset descriptor and rows disagree'
			USING ERRCODE = '23514';
	END IF;
	RETURN NEW;
END;
$$;
