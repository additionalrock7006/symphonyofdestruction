import { useState, useEffect } from 'react';
import Rating from '@mui/material/Rating';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Stack from '@mui/material/Stack';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import Divider from '@mui/material/Divider';
import { API_BASE_URL } from './api.js';

export default function StarRating() {
  const [reviews, setReviews] = useState([]);
  const [writeOpen, setWriteOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);

  const [value, setValue] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`${API_BASE_URL}/api/reviews`)
      .then((res) => res.json())
      .then((data) => setReviews(Array.isArray(data) ? data : []))
      .catch((err) => console.error('Failed to load reviews:', err));
  }, []);

  const handleCloseWrite = () => {
    setWriteOpen(false);
    setValue(0);
    setComment('');
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (value < 0.5) {
      setError('Please select a star rating before submitting.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      const res = await fetch(`${API_BASE_URL}/api/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating: value,
          comment: comment.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Failed to submit review');
      }

      console.log('Submitted review:', data.review);
      if (data.review) {
        setReviews((prev) => [data.review, ...prev]);
      }
      handleCloseWrite();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Stack
        direction="row"
        spacing={2}
        sx={{
          position: 'sticky',
          top: 24,
          ml: 4,
          zIndex: 10,
        }}
      >
        <Button variant="contained" onClick={() => setWriteOpen(true)}>
          Leave a Review
        </Button>
        <Button variant="outlined" onClick={() => setListOpen(true)}>
          View Reviews ({reviews.length})
        </Button>
      </Stack>

      {/* Modal 1: Submit a Review */}
      <Dialog open={writeOpen} onClose={handleCloseWrite} fullWidth maxWidth="xs">
        <form onSubmit={handleSubmit}>
          <DialogTitle>Leave us a review!</DialogTitle>

          <DialogContent dividers>
            <Rating
              name="star-rating"
              value={value}
              precision={0.5}
              size="large"
              onChange={(_, newValue) => {
                setValue(newValue ?? 0);
                if (error) setError('');
              }}
            />

            <TextField
              fullWidth
              multiline
              rows={3}
              margin="normal"
              label="Write your review..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />

            {error && (
              <Typography color="error" variant="body2" sx={{ mt: 1 }}>
                {error}
              </Typography>
            )}
          </DialogContent>

          <DialogActions>
            <Button onClick={handleCloseWrite} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Review'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Modal 2: View All Reviews + Owner Replies */}
      <Dialog
        open={listOpen}
        onClose={() => setListOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>All Reviews ({reviews.length})</DialogTitle>

        <DialogContent dividers>
          {reviews.length === 0 ? (
            <Typography color="text.secondary">
              No reviews yet. Be the first to leave one!
            </Typography>
          ) : (
            <Stack divider={<Divider />} spacing={2}>
              {reviews.map((review) => (
                <Box key={review.id}>
                  <Stack
                    direction="row"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <Rating
                      value={Number(review.rating) || 0}
                      precision={0.5}
                      readOnly
                      size="small"
                    />
                    <Typography variant="caption" color="text.secondary">
                      {review.createdAt
                        ? new Date(review.createdAt).toLocaleString()
                        : ''}
                    </Typography>
                  </Stack>

                  {review.comment && (
                    <Typography variant="body2" sx={{ mt: 0.5 }}>
                      {review.comment}
                    </Typography>
                  )}

                  {review.ownerReply && (
                    <Box
                      sx={{
                        mt: 1,
                        pl: 1.5,
                        py: 0.5,
                        borderLeft: '3px solid',
                        borderColor: 'primary.main',
                        bgcolor: 'action.hover',
                        borderRadius: '0 4px 4px 0',
                      }}
                    >
                      <Typography variant="caption" fontWeight={700} display="block">
                        Owner Response
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {review.ownerReply}
                      </Typography>
                    </Box>
                  )}
                </Box>
              ))}
            </Stack>
          )}
        </DialogContent>

        <DialogActions>
          <Button onClick={() => setListOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
