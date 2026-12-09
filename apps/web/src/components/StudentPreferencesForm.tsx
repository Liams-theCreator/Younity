import { useState } from 'react'
import PreferenceIcon from './PreferenceIcon'
import ReferenceIcon from './ReferenceIcon'
import type {
  PreferenceErrors,
  StudentPreferences,
} from '../registration/studentPreferences'
import {
  academicLevels,
  disciplines,
  interests,
  opportunityFormats,
  validatePreferences,
} from '../registration/studentPreferences'

export default function StudentPreferencesForm({
  preferences,
  onChange,
  onBack,
  onSubmit,
  onSkip,
  disabled = false,
  mode = 'registration',
}: {
  preferences: StudentPreferences
  onChange: (next: StudentPreferences) => void
  onBack?: () => void
  onSubmit: () => void
  onSkip?: () => void
  disabled?: boolean
  mode?: 'registration' | 'preferences'
}) {
  const [errors, setErrors] = useState<PreferenceErrors>({})

  function update<K extends keyof StudentPreferences>(
    field: K,
    value: StudentPreferences[K],
  ) {
    onChange({ ...preferences, [field]: value })
    setErrors((current) => ({
      ...current,
      [field]: undefined,
    }))
  }

  return (
    <form
      className="student-preferences"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()

        const nextErrors = validatePreferences(preferences)

        if (
          mode === 'preferences' &&
          new Set(preferences.interests).size < 2
        ) {
          nextErrors.interests =
            'Select at least two different interests.'
        }

        setErrors(nextErrors)

        if (Object.keys(nextErrors).length) {
          const group = nextErrors.discipline
            ? 'discipline'
            : nextErrors.academicLevel
              ? 'academicLevel'
              : nextErrors.interests
                ? 'interests'
                : 'formats'

          document
            .querySelector<HTMLInputElement>(
              `[data-preference-group="${group}"] input`,
            )
            ?.focus()

          return
        }

        onSubmit()
      }}
    >
      <fieldset disabled={disabled} className="contents">
        {mode === 'registration' && (
          <p className="helper">Choose optional preferences, then create your account.</p>
        )}

        <fieldset
          data-preference-group="discipline"
          aria-describedby={
            errors.discipline
              ? 'discipline-error'
              : mode === 'registration' ? 'discipline-hint' : undefined
          }
        >
          <legend>
            {mode === 'preferences' && (
              <><ReferenceIcon name="domain" /> 1. </>
            )}
            Field of Study & Academic Discipline{' '}
            <span className="preference-optional">optional</span>
          </legend>

          {mode === 'registration' && (
            <p className="preference-hint" id="discipline-hint">
              Select your primary concentration
            </p>
          )}

          <div className="discipline-grid">
            {disciplines.map((option) => (
              <label
                className="discipline-choice"
                key={option.label}
              >
                <input
                  type="checkbox"
                  name="discipline"
                  value={option.label}
                  checked={
                    preferences.discipline === option.label
                  }
                  onChange={() =>
                    update(
                      'discipline',
                      preferences.discipline === option.label
                        ? ''
                        : option.label,
                    )
                  }
                  aria-invalid={Boolean(errors.discipline)}
                  aria-describedby={
                    errors.discipline
                      ? 'discipline-error'
                      : undefined
                  }
                />

                <span className="discipline-card">
                  <span className="discipline-icon">
                    <PreferenceIcon kind={option.icon} />
                  </span>
                  <span
                    className="selection-mark"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  <strong>{option.label}</strong>
                  {mode === 'registration' && <small>{option.detail}</small>}
                </span>
              </label>
            ))}
          </div>

          {errors.discipline && (
            <p className="field-error" id="discipline-error">
              {errors.discipline}
            </p>
          )}
        </fieldset>

        <fieldset
          data-preference-group="academicLevel"
          aria-describedby={
            errors.academicLevel
              ? 'academic-level-error'
              : undefined
          }
        >
          <legend className="academic-level-legend">
            Current Academic Level in Morocco{' '}
            <span className="preference-optional">optional</span>
          </legend>

          <div className="academic-level-grid">
            {academicLevels.map((option) => (
              <label className="level-choice" key={option}>
                <input
                  type="checkbox"
                  name="academicLevel"
                  value={option}
                  checked={
                    preferences.academicLevel === option
                  }
                  onChange={() =>
                    update(
                      'academicLevel',
                      preferences.academicLevel === option
                        ? ''
                        : option,
                    )
                  }
                  aria-invalid={Boolean(errors.academicLevel)}
                  aria-describedby={
                    errors.academicLevel
                      ? 'academic-level-error'
                      : undefined
                  }
                />
                <span>{option}</span>
              </label>
            ))}
          </div>

          {errors.academicLevel && (
            <p
              className="field-error"
              id="academic-level-error"
            >
              {errors.academicLevel}
            </p>
          )}
        </fieldset>

        <fieldset
          data-preference-group="interests"
          aria-describedby={errors.interests ? 'interests-error interests-hint' : 'interests-hint'}
        >
          <legend>
            {mode === 'preferences' && (
              <><ReferenceIcon name="interests" /> 2. </>
            )}
            Topics &amp; Activities of Interest
          </legend>

          {mode === 'preferences' ? (
            <p className="interest-count" id="interests-hint" aria-live="polite">
              {preferences.interests.length} selected <span>(minimum 2)</span>
            </p>
          ) : (
            <p className="preference-hint" id="interests-hint">
              Select the interests you care about (optional).
            </p>
          )}

          <div className="interest-options">
            {interests.map((option, index) => (
              <label className="interest-choice" key={option}>
                <input
                  type="checkbox"
                  name="interests"
                  checked={preferences.interests.includes(option)}
                  onChange={() =>
                    update(
                      'interests',
                      preferences.interests.includes(option)
                        ? preferences.interests.filter(
                            (value) => value !== option,
                          )
                        : [...preferences.interests, option],
                    )
                  }
                  aria-invalid={Boolean(errors.interests)}
                  aria-describedby={
                    errors.interests
                      ? 'interests-error'
                      : undefined
                  }
                />

                <span>
                  <PreferenceIcon
                    kind={
                      disciplines[index % disciplines.length]
                        .icon
                    }
                  />
                  {option}
                  <span className="chip-check" aria-hidden="true">
                    ✓
                  </span>
                </span>
              </label>
            ))}
          </div>

          {errors.interests && (
            <p className="field-error" id="interests-error">
              {errors.interests}
            </p>
          )}
        </fieldset>

        <fieldset
          data-preference-group="formats"
          aria-describedby={
            errors.formats ? 'formats-error' : undefined
          }
        >
          <legend>
            {mode === 'preferences' && (
              <><ReferenceIcon name="tune" /> 3. </>
            )}
            Preferred Opportunity Formats
          </legend>

          <div className="format-grid">
            {opportunityFormats.map((option) => (
              <label
                className="format-choice"
                key={option.label}
              >
                <input
                  type="checkbox"
                  name="formats"
                  checked={preferences.formats === option.label}
                  onChange={() =>
                    update(
                      'formats',
                      preferences.formats === option.label
                        ? ''
                        : option.label,
                    )
                  }
                />

                <span>
                  <strong>{option.label}</strong>
                  {mode === 'registration' && <small>{option.detail}</small>}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {errors.formats && (
          <p className="field-error" id="formats-error">
            {errors.formats}
          </p>
        )}

        <div className="preference-actions">
          {onBack && (
            <button
              className="secondary"
              type="button"
              onClick={onBack}
            >
              {mode === 'preferences'
                ? 'Back to profile'
                : 'Back to Account Info'}
            </button>
          )}

          <div>
            {mode === 'registration' && onSkip && (
              <button
                className="preference-skip"
                type="button"
                onClick={onSkip}
              >
                Skip for now, I'll set this later
              </button>
            )}

            <button className="primary" type="submit">
              {mode === 'preferences'
                ? 'Save preferences & enter Younity'
                : 'Create student account'}
              {mode === 'preferences' && <ReferenceIcon name="arrow_forward" />}
            </button>
          </div>
        </div>
      </fieldset>
    </form>
  )
}
