-- High blood pressure readings alert the family.
alter table public.alerts drop constraint if exists alerts_kind_check;
alter table public.alerts add constraint alerts_kind_check check (kind in ('reminder','nomotion','motion_missed','meds','unplugged','battery_low','offline','bp_high'));
