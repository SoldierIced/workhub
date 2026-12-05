# Health on the phone

Part of [Remote access](remote-access.md). With the *Health* capability, the phone shows the
computer's Health, only to look: the environments and why each is in its state, the metric alerts,
and the views of the profile's metrics file with their metrics. Resolving, pinning or snoozing an
alert, refreshing the sources, people, log sources and flow maps stay on the computer.

## Health: one page that scrolls

**Health** is one summary, read from top to bottom, with no tabs:

- **Environments**, the worst first. Each says its state (*Degraded*, *Blind*, *Healthy*,
  *Unreachable*) and one line: what makes it degraded, why it is blind (a service that stopped
  reporting, a signal that could not be read), or how many services report. Tap one to see its
  blind spots, its errors by service, its pods, the services that stopped reporting and its slow
  endpoints. Error groups, pod events and traces are on the computer.
- **Alerts**: the high alerts that wait (not snoozed), with how many are open in all. *See all N
  alerts* opens the full list.
- **Metrics · <view>**: the metrics of one view of the metrics file, each with its state, what it
  is read against (its goal, the typical day), its last 14 days as bars, its number and how it
  moved. The day on the right is the day most of them speak of; a metric that is complete later
  (a funnel) names its own day. Tap the heading to open the view, a metric to open it. *See all N
  metric views* lists the views.

The heading says when the computer last read the data (and *Demo data* in the demo). The round
arrow reads what the computer has again; it does not ask the sources (that is the computer's
refresh).

## Alerts

The list shows every open alert: the ones that wait first, highest severity first, then the
snoozed ones under *Snoozed*, each saying until when. Each alert shows its severity, its metric (in
your language when the computer translates it), where it is (subject and segment), its change and
its last 14 days. A rate says how many points it moved (*−11.6 pts*), a count its percentage.

Tap an alert to open it: its change against what is typical (*130 on Dec 4, against 40.1 typical
of the previous 7 business days*), its days as a curve over the typical line (dashed), its metric,
subject, segment, rule and the day it was first seen, and *Open in <site>* when it has a link to its
source. Resolving, pinning or snoozing is done on the computer; the phone says so.

## Metric views

*Metric views* lists the views of the metrics file under their groups, each with its description
and how many metrics it has. The view you open is the one Health shows from then on (marked *On
Health*); the phone keeps that choice for each profile.

A view opens with its summary sentence, the one the computer's view writes. The phone does not read
the splits behind a funnel's reasons, so a sentence that names the main reason of a loss leaves
that part out, and when a number of the sentence is missing it shows the summary's short lines
instead. Under it, its metrics as cards, two by two: the number, the change against a typical day,
14 days of bars (the goal as a soft band) and the state (*On track*, *Watch*, *Needs attention*,
*Not enough data*). A view with a funnel shows each step and its share of the first. Tap the title
(*Metrics · Onboarding*) to switch to another view.

## A metric

A metric opens with the number of its last complete day, its change against a typical day (the
mean of the 7 days before) and its state. Below, its last 7, 30 or 90 days with the goal as a band
and the typical day as a dashed line, why it is in its state, today so far (*partial*), the typical
day, the goal and its last days, each against its own typical day.

## When there is nothing to show

- *Health is off for this profile*: turn it on in Settings → Profiles → Screens → Health on the
  computer.
- *No metrics file*: import one in Health → Metrics on the computer.
- *This view has no numbers yet*: the computer reads its sources every few minutes. A metric whose
  source was never read says *Not read yet*; one whose last read failed keeps its numbers and says
  why.
- An environment section that is not set up says what is missing (no connection, an incomplete
  one, no environment).
- The computer runs an older version of Workhub: the phone asks to update it.
