| run | requests to | served | refused at capacity | failed otherwise |
|-----|-------------|--------|---------------------|------------------|
| autoscaling on, no limit (3 runs) | simulation API | 30.4% (23.4 to 32.4) | 0.0% (0.0 to 0.0) | 69.6% (67.6 to 76.6) |
| autoscaling on, no limit (3 runs) | every other service | 89.8% (83.6 to 91.9) | 0.0% (0.0 to 0.0) | 10.2% (8.1 to 16.4) |
| autoscaling on, with the limit (3 runs) | simulation API | 70.2% (69.8 to 85.2) | 29.0% (14.8 to 29.8) | 0.0% (0.0 to 1.2) |
| autoscaling on, with the limit (3 runs) | every other service | 99.7% (98.8 to 100.0) | 0.0% (0.0 to 0.0) | 0.3% (0.0 to 1.2) |
| held at 2 copies, no limit (3 runs) | simulation API | 24.0% (20.8 to 28.3) | 0.0% (0.0 to 0.0) | 76.0% (71.7 to 79.2) |
| held at 2 copies, no limit (3 runs) | every other service | 92.5% (91.7 to 92.5) | 0.0% (0.0 to 0.0) | 7.5% (7.5 to 8.3) |
| held at 2 copies, with the limit (3 runs) | simulation API | 75.0% (72.5 to 76.4) | 23.6% (22.0 to 26.9) | 0.5% (0.0 to 3.0) |
| held at 2 copies, with the limit (3 runs) | every other service | 97.1% (93.7 to 100.0) | 0.0% (0.0 to 0.0) | 2.9% (0.0 to 6.3) |
| climb to 1200, with the limit (2 runs) | simulation API | 48.3% (39.2 to 57.3) | 20.9% (15.8 to 26.1) | 30.8% (26.9 to 34.7) |
| climb to 1200, with the limit (2 runs) | every other service | 68.7% (64.7 to 72.8) | 0.0% (0.0 to 0.0) | 31.3% (27.2 to 35.3) |
